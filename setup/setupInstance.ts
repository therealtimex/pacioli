import {
  ensureTillCashAccount,
  ensureTillOverShortAccounts,
} from 'models/inventory/Point of Sale/tillSessionCore';
import { Fyo } from 'fyo';
import {
  ensureChartInventoryDefaults,
  ensureStockAdjustmentDefaults,
} from 'models/inventory/stockAccounts';
import { DocValueMap } from 'fyo/core/types';
import { Doc } from 'fyo/model/doc';
import { createNumberSeries } from 'fyo/model/naming';
import { DEFAULT_LOCALE, DEFAULT_SERIES_START } from 'fyo/utils/consts';
import {
  AccountRootTypeEnum,
  AccountTypeEnum,
} from 'models/baseModels/Account/types';
import { AccountingSettings } from 'models/baseModels/AccountingSettings/AccountingSettings';
import { setupTimeZone } from 'models/companyTimeZone';
import { numberSeriesDefaultsMap } from 'models/baseModels/Defaults/Defaults';
import { InventorySettings } from 'models/inventory/InventorySettings';
import { ValuationMethod } from 'models/inventory/types';
import { ModelNameEnum } from 'models/types';
import { createRegionalRecords } from 'regional';
import { initializeInstance, setCurrencySymbols } from 'setup/initialization';
import { getRandomString } from 'utils';
import { getDefaultLocations, getDefaultUOMs } from 'utils/defaults';
import { getCountryCodeFromCountry, getCountryInfo } from 'utils/misc';
import { CountryInfo } from 'utils/types';
import { COAPack, CreateCOA, getAccountName } from './createCOA';
import { seedHoaFunds } from 'models/fund/funds';
import { US_HOA } from 'models/statements/packWords';
import {
  ORGANIZATION_TYPE_FIELD,
  PRIVATE_FOUNDATION,
  setupOrganizationType,
} from 'models/organizationType';
import { ensureFoundationAccounts } from 'models/foundation/accounts';
import {
  ensureOwnerAccounts,
  SOLE_PROPRIETOR,
} from 'models/soleProprietor/accounts';
import { SetupWizardOptions } from './types';
import { withDbTransaction } from 'models/dbTransaction';

export default async function setupInstance(
  dbPath: string,
  setupWizardOptions: SetupWizardOptions,
  fyo: Fyo
) {
  const { companyName, country, bankName, chartOfAccounts } =
    setupWizardOptions;

  fyo.store.skipTelemetryLogging = true;
  // The file, its tables, the patches and the instance's own rows. Outside
  // the transaction: PRAGMA foreign_keys does nothing inside one, and a
  // patch opens a knex transaction of its own.
  await initializeDatabase(dbPath, country, fyo);
  // core r112 (plan-setup-one-transaction.md, the lead's GO): the company's
  // records in one transaction, so a failure anywhere (or a crash) leaves
  // none of them, and the file is written with one commit, not one per row
  // (about 0.8 s to 0.45 s on a MacBook; far more on a slow disk).
  await withDbTransaction(fyo, async () => {
    await updateSystemSettings(setupWizardOptions, fyo);
    await updateAccountingSettings(setupWizardOptions, fyo);
    await updatePrintSettings(setupWizardOptions, fyo);

    await createCurrencyRecords(fyo);
    await createAccountRecords(bankName, country, chartOfAccounts, fyo);
    await storeOrganizationType(setupWizardOptions, fyo);
    await createRegionalRecords(country, fyo);
    await createDefaultEntries(fyo);
    await createDefaultNumberSeries(fyo);
    await updateInventorySettings(fyo);

    await completeSetup(companyName, fyo);
  });
  if (!Object.keys(fyo.currencySymbols).length) {
    await setCurrencySymbols(fyo);
  }

  fyo.store.skipTelemetryLogging = false;
}

/**
 * #107/#98 (core r95): the organization's type, stored on the company. A
 * type given is checked again here (setup's callers check it first, with
 * the field): one of the country's, with a pack, and the chart its own.
 * None given: the chart's type, or nothing for a chart without one.
 */
async function storeOrganizationType(
  { country, chartOfAccounts, organizationType }: SetupWizardOptions,
  fyo: Fyo
) {
  const code = getCountryCodeFromCountry(country);
  const { organizationType: type, chartOfAccounts: chart } =
    setupOrganizationType(
      { name: country, code },
      organizationType,
      chartOfAccounts
    );
  if (chart !== chartOfAccounts) {
    throw new Error(
      `chartOfAccounts: "${chartOfAccounts}" is not the chart of organization type "${String(
        organizationType
      )}" (${chart})`
    );
  }
  if (type) {
    await fyo.singles.AccountingSettings!.setAndSync(
      ORGANIZATION_TYPE_FIELD,
      type
    );
  }
  // #105-1: a private foundation's own accounts, beside the nonprofit
  // chart's (models/foundation/accounts.ts).
  if (type === PRIVATE_FOUNDATION) await ensureFoundationAccounts(fyo);
  // Issue 170: a sole proprietor's Owner's Capital and Owner's Draws.
  if (type === SOLE_PROPRIETOR) await ensureOwnerAccounts(fyo);
}

async function createDefaultEntries(fyo: Fyo) {
  /**
   * Create default UOM entries
   */
  for (const uom of getDefaultUOMs(fyo)) {
    await checkAndCreateDoc(ModelNameEnum.UOM, uom, fyo);
  }

  for (const loc of getDefaultLocations(fyo)) {
    await checkAndCreateDoc(ModelNameEnum.Location, loc, fyo);
  }
}

async function initializeDatabase(dbPath: string, country: string, fyo: Fyo) {
  const countryCode = getCountryCodeFromCountry(country);
  await initializeInstance(dbPath, true, countryCode, fyo);
}

async function updateAccountingSettings(
  {
    companyName,
    country,
    chartOfAccounts,
    fullname,
    email,
    bankName,
    fiscalYearStart,
    fiscalYearEnd,
  }: SetupWizardOptions,
  fyo: Fyo
) {
  const accountingSettings = (await fyo.doc.getDoc(
    'AccountingSettings'
  )) as AccountingSettings;
  await accountingSettings.setAndSync({
    companyName,
    country,
    chartOfAccounts,
    fullname,
    email,
    bankName,
    fiscalYearStart,
    fiscalYearEnd,
  });
  return accountingSettings;
}

async function updatePrintSettings(
  { logo, companyName, email }: SetupWizardOptions,
  fyo: Fyo
) {
  const printSettings = await fyo.doc.getDoc('PrintSettings');
  await printSettings.setAndSync({
    logo,
    companyName,
    email,
    displayLogo: logo ? true : false,
  });
}

async function updateSystemSettings(
  { country, currency: companyCurrency, timeZone }: SetupWizardOptions,
  fyo: Fyo
) {
  const countryInfo = getCountryInfo();
  const countryOptions = countryInfo[country] as CountryInfo;
  // #168 (task cur2): no silent INR (DEFAULT_CURRENCY) for a country with
  // no currency of its own; the server refuses it before this.
  const currency = companyCurrency ?? countryOptions.currency;
  if (!currency) {
    throw new Error(
      `Cannot set up the company: ${country} has no currency of its own and none was given.`
    );
  }
  const locale = countryOptions.locale ?? DEFAULT_LOCALE;
  const countryCode = getCountryCodeFromCountry(country);
  const systemSettings = await fyo.doc.getDoc('SystemSettings');
  const instanceId = getRandomString();

  // #84 (lead core2 r106): only a zone given is stored; without one the
  // company reads its country's (`country`), or UTC (`fallback`) for a
  // country with several, until the owner picks.
  const zone = setupTimeZone(timeZone);

  await systemSettings.setAndSync({
    locale,
    currency,
    instanceId,
    countryCode,
    ...(zone ? { timeZone: zone } : {}),
  });
}

async function createCurrencyRecords(fyo: Fyo) {
  const promises: Promise<Doc | undefined>[] = [];
  const queue: string[] = [];
  const countrySettings = Object.values(getCountryInfo()) as CountryInfo[];

  for (const country of countrySettings) {
    const {
      currency,
      currency_fraction,
      currency_fraction_units,
      smallest_currency_fraction_value,
      currency_symbol,
    } = country;

    if (!currency || queue.includes(currency)) {
      continue;
    }

    const docObject = {
      name: currency,
      fraction: currency_fraction ?? '',
      fractionUnits: currency_fraction_units ?? 100,
      smallestValue: smallest_currency_fraction_value ?? 0.01,
      symbol: currency_symbol ?? '',
    };

    const doc = checkAndCreateDoc('Currency', docObject, fyo);
    promises.push(doc);
    queue.push(currency);
  }
  return Promise.all(promises);
}

export async function createAccountRecords(
  bankName: string,
  country: string,
  chartOfAccounts: string,
  fyo: Fyo
) {
  const createCOA = new CreateCOA(chartOfAccounts, fyo);
  const pack = await createCOA.run();
  // #89: a reporting pack's chart is stored on the company, once.
  if (pack.reportingPack) {
    await fyo.singles.AccountingSettings!.setAndSync(
      'reportingPack',
      pack.reportingPack
    );
  }
  // #104 P1: a homeowners' association's chart comes with its two funds.
  if (pack.reportingPack === US_HOA) await seedHoaFunds(fyo);
  if (pack.createBankAccount === false) {
    await createDiscountAccount(fyo);
    await setDefaultAccounts(fyo, pack);
    return;
  }

  const parentAccount = await getBankAccountParentName(country, fyo);
  // #89 v2: a pack may number the bank account ("1021 - Bank").
  const number = pack.bankAccountNumber;
  const bankAccountDoc = {
    name: await bankAccountName(
      fyo,
      getAccountName(
        bankName,
        number,
        pack.accountNameFormat === 'number-first'
      ),
      String(parentAccount)
    ),
    rootType: AccountRootTypeEnum.Asset,
    parentAccount,
    accountType: 'Bank',
    isGroup: false,
    ...(number ? { accountNumber: number } : {}),
  };

  await checkAndCreateDoc('Account', bankAccountDoc, fyo);
  await createDiscountAccount(fyo);
  await setDefaultAccounts(fyo, pack);
}

/**
 * Pacioli (#1, lead core2-task queued): a pack may already hold an account
 * with the bank's name (nl: the group "Bank", with RABO Bank under it).
 * Frappe Books deleted a same-named account of another shape to make the
 * bank account, which failed on the group's children, so an nl company
 * could not be set up. The bank account now takes the next free name
 * ("Bank 2", …); the same bank account (a re-run) is reused.
 */
async function bankAccountName(
  fyo: Fyo,
  bankName: string,
  parentAccount: string
): Promise<string> {
  for (let n = 1; ; n++) {
    const name = n === 1 ? bankName : `${bankName} ${n}`;
    const row = (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['isGroup', 'accountType', 'parentAccount'],
        filters: { name },
      })) as { isGroup: unknown; accountType: string; parentAccount: string }[]
    )[0];
    if (!row) {
      return name;
    }
    if (
      !row.isGroup &&
      row.accountType === 'Bank' &&
      row.parentAccount === parentAccount
    ) {
      return name;
    }
  }
}

export async function createDiscountAccount(fyo: Fyo) {
  const incomeAccountName = fyo.t`Indirect Income`;
  const accountExists = await fyo.db.exists(
    ModelNameEnum.Account,
    incomeAccountName
  );

  if (!accountExists) {
    return;
  }

  const discountAccountName = fyo.t`Discounts`;
  const discountAccountDoc = {
    name: discountAccountName,
    rootType: AccountRootTypeEnum.Income,
    parentAccount: incomeAccountName,
    accountType: 'Income Account',
    isGroup: false,
  };

  await checkAndCreateDoc(ModelNameEnum.Account, discountAccountDoc, fyo);
  await fyo.singles.AccountingSettings!.setAndSync(
    'discountAccount',
    discountAccountName
  );
}

async function setDefaultAccounts(fyo: Fyo, pack?: COAPack) {
  // #89: a pack naming its defaults by number (the US nonprofit chart has
  // no "Write Off", "Round Off" or "Indirect Income") sets them so; a pack
  // without them keeps the Standard names below.
  if (pack?.defaults) {
    for (const [key, number] of Object.entries(pack.defaults)) {
      const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name'],
        filters: { accountNumber: number, isGroup: false },
      })) as { name: string }[];
      if (rows.length === 1) {
        await fyo.singles.AccountingSettings!.setAndSync(key, rows[0].name);
      }
    }
    await setTillDefaults(fyo, pack);
    return;
  }
  await setDefaultAccount('writeOffAccount', fyo.t`Write Off`, fyo);
  const isSet = await setDefaultAccount(
    'roundOffAccount',
    fyo.t`Rounded Off`,
    fyo
  );

  if (!isSet) {
    await setDefaultAccount('roundOffAccount', fyo.t`Round Off`, fyo);
  }
}

/**
 * #89 v2: the till's over/short accounts a pack names by number; the
 * till's own setup (ensureTillOverShortAccounts) then keeps them.
 */
async function setTillDefaults(fyo: Fyo, pack: COAPack) {
  const update: Record<string, string> = {};
  for (const [key, number] of Object.entries(pack.tillDefaults ?? {})) {
    const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name'],
      filters: { accountNumber: number, isGroup: false },
    })) as { name: string }[];
    if (rows.length === 1) update[key] = rows[0].name;
  }
  if (Object.keys(update).length) {
    await fyo.db.update(ModelNameEnum.POSSettings, update);
    await fyo.singles.POSSettings?.load();
  }
}

async function setDefaultAccount(key: string, accountName: string, fyo: Fyo) {
  const accountExists = await fyo.db.exists(ModelNameEnum.Account, accountName);
  if (!accountExists) {
    return false;
  }

  await fyo.singles.AccountingSettings!.setAndSync(key, accountName);
  return true;
}

async function completeSetup(companyName: string, fyo: Fyo) {
  await fyo.singles.AccountingSettings!.setAndSync('setupComplete', true);
}

async function checkAndCreateDoc(
  schemaName: string,
  docObject: DocValueMap,
  fyo: Fyo
): Promise<Doc | undefined> {
  const canCreate = await checkIfExactRecordAbsent(schemaName, docObject, fyo);
  if (!canCreate) {
    return;
  }

  const doc = fyo.doc.getNewDoc(schemaName, docObject);
  return doc.sync();
}

async function checkIfExactRecordAbsent(
  schemaName: string,
  docMap: DocValueMap,
  fyo: Fyo
) {
  const name = docMap.name as string;
  const newDocObject = Object.assign({}, docMap);

  const rows = await fyo.db.getAllRaw(schemaName, {
    fields: ['*'],
    filters: { name },
  });

  if (rows.length === 0) {
    return true;
  }

  const storedDocObject = rows[0];
  const matchList = Object.keys(newDocObject).map((key) => {
    const newValue = newDocObject[key];
    const storedValue = storedDocObject[key];
    return newValue == storedValue; // Should not be type sensitive.
  });

  if (!matchList.every(Boolean)) {
    // Pacioli (#1): a chart's own account is never deleted to make a
    // default one (it may have children, or be the account a pack meant);
    // the default is skipped instead.
    if (schemaName === ModelNameEnum.Account) {
      return false;
    }
    await fyo.db.delete(schemaName, name);
    return true;
  }

  return false;
}

async function getBankAccountParentName(country: string, fyo: Fyo) {
  const parentBankAccount = await fyo.db.getAllRaw('Account', {
    fields: ['*'],
    filters: { isGroup: true, accountType: 'Bank' },
  });

  if (parentBankAccount.length === 0) {
    // This should not happen if the fixtures are correct.
    return 'Bank Accounts';
  } else if (parentBankAccount.length > 1) {
    switch (country) {
      case 'Indonesia':
        return 'Bank Rupiah - 1121.000';
      default:
        break;
    }
  }

  return parentBankAccount[0].name;
}

async function createDefaultNumberSeries(fyo: Fyo) {
  const numberSeriesFields = Object.values(fyo.schemaMap)
    .map((f) => f?.fields)
    .flat()
    .filter((f) => f?.fieldname === 'numberSeries');

  for (const field of numberSeriesFields) {
    const defaultValue = field?.default as string | undefined;
    const schemaName = field?.schemaName;
    if (!defaultValue || !schemaName) {
      continue;
    }

    await createNumberSeries(
      defaultValue,
      schemaName,
      DEFAULT_SERIES_START,
      fyo
    );

    const defaultKey = numberSeriesDefaultsMap[schemaName];
    if (!defaultKey || fyo.singles.Defaults?.[defaultKey]) {
      continue;
    }

    await fyo.singles.Defaults?.setAndSync(defaultKey as string, defaultValue);
  }
}

export async function updateInventorySettings(fyo: Fyo) {
  const inventorySettings = (await fyo.doc.getDoc(
    ModelNameEnum.InventorySettings
  )) as InventorySettings;

  if (!inventorySettings.valuationMethod) {
    await inventorySettings.set('valuationMethod', ValuationMethod.FIFO);
  }
  const accountTypeDefaultMap = {
    [AccountTypeEnum.Stock]: 'stockInHand',
    [AccountTypeEnum['Stock Received But Not Billed']]:
      'stockReceivedButNotBilled',
    [AccountTypeEnum['Cost of Goods Sold']]: 'costOfGoodsSold',
  } as Record<string, string>;

  for (const accountType in accountTypeDefaultMap) {
    const accounts = (await fyo.db.getAllRaw('Account', {
      filters: { accountType, isGroup: false },
    })) as { name: string }[];

    if (!accounts.length) {
      continue;
    }

    const settingName = accountTypeDefaultMap[accountType]!;
    await inventorySettings.set(settingName, accounts[0].name);
  }

  const location = fyo.t`Stores`;
  if (await fyo.db.exists(ModelNameEnum.Location, location)) {
    await inventorySettings.set('defaultLocation', location);
  }

  await inventorySettings.sync();
  // Pacioli (#18): the chart's own inventory accounts (r8), then the
  // receipt and issue adjustment accounts (r7 item 3).
  await ensureChartInventoryDefaults(fyo, undefined, { atSetup: true });
  await ensureStockAdjustmentDefaults(fyo, { atSetup: true });
  // Pacioli (#21): the till's cash account is a non-group Cash account.
  await ensureTillCashAccount(fyo);
  await ensureTillOverShortAccounts(fyo, { atSetup: true });
}
