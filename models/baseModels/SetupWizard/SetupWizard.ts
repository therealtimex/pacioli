import { setupToday } from 'models/companyTimeZone';
import { t } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { FormulaMap, ListsMap, ValidationMap } from 'fyo/model/types';
import { validateEmail } from 'fyo/model/validationFunction';
import { DateTime } from 'luxon';
import { getCountryInfo, getFiscalYear } from 'utils/misc';

function getCurrencyList(): { countryCode: string; name: string }[] {
  const result: { countryCode: string; name: string }[] = [];
  const countryInfo = getCountryInfo();
  for (const info of Object.values(countryInfo)) {
    const { currency, code } = info ?? {};
    if (typeof currency !== 'string' || typeof code !== 'string') {
      continue;
    }

    result.push({ name: currency, countryCode: code });
  }
  return result;
}

/**
 * A chart setup offers. Pacioli (#89): `pack` names a reporting pack's
 * chart (fixtures/verified/<pack>.json) and the id setup accepts for it
 * ("us-nonprofit"); `optional` charts are offered for their country but
 * never its default (the Standard chart stays the United States' default).
 */
export interface COAEntry {
  name: string;
  countryCode: string;
  pack?: string;
  optional?: boolean;
}

/** The chart a setup value names: its name, or a pack's id. */
export function findCOA(value: unknown): COAEntry | undefined {
  if (typeof value !== 'string') return undefined;
  return getCOAList().find((c) => c.name === value || c.pack === value);
}

export function getCOAList(): COAEntry[] {
  return [
    { name: t`Standard Chart of Accounts`, countryCode: '' },

    { countryCode: 'ae', name: 'U.A.E - Chart of Accounts' },
    {
      countryCode: 'ca',
      name: 'Canada - Plan comptable pour les provinces francophones',
    },
    { countryCode: 'gt', name: 'Guatemala - Cuentas' },
    { countryCode: 'hu', name: 'Hungary - Chart of Accounts' },
    { countryCode: 'id', name: 'Indonesia - Chart of Accounts' },
    { countryCode: 'in', name: 'India - Chart of Accounts' },
    { countryCode: 'mx', name: 'Mexico - Plan de Cuentas' },
    { countryCode: 'ni', name: 'Nicaragua - Catalogo de Cuentas' },
    { countryCode: 'nl', name: 'Netherlands - Grootboekschema' },
    { countryCode: 'sg', name: 'Singapore - Chart of Accounts' },
    { countryCode: 'fr', name: 'France - Plan Comptable General' },
    { countryCode: 'vn', name: 'Vietnam - Hệ thống tài khoản TT133' },
    // #110: Circular 99/2025's chart, for the tt99 organization type;
    // TT133 stays Vietnam's default.
    {
      countryCode: 'vn',
      name: 'Vietnam - Hệ thống tài khoản TT99',
      pack: 'vn-tt99',
      optional: true,
    },
    {
      countryCode: 'us',
      name: 'United States - Nonprofit (net assets)',
      pack: 'us-nonprofit',
      optional: true,
    },
    // #104 P0: the homeowners' or condo association's chart (funds).
    {
      countryCode: 'us',
      name: 'United States - Homeowners or condo association (funds)',
      pack: 'us-hoa',
      optional: true,
    },
    /*  
    { countryCode: 'th', name: 'Thailand - Chart of Accounts' },
    { countryCode: 'us', name: 'United States - Chart of Accounts' },
    { countryCode: 've', name: 'Venezuela - Plan de Cuentas' },
    { countryCode: 'za', name: 'South Africa - Chart of Accounts' },
    { countryCode: 'de', name: 'Germany - Kontenplan' },
    { countryCode: 'it', name: 'Italy - Piano dei Conti' },
    { countryCode: 'es', name: 'Spain - Plan de Cuentas' },
    { countryCode: 'pt', name: 'Portugal - Plan de Contas' },
    { countryCode: 'pl', name: 'Poland - Rejestr Kont' },
    { countryCode: 'ro', name: 'Romania - Contabilitate' },
    { countryCode: 'ru', name: 'Russia - Chart of Accounts' },
    { countryCode: 'se', name: 'Sweden - Kontoplan' },
    { countryCode: 'ch', name: 'Switzerland - Kontenplan' },
    { countryCode: 'tr', name: 'Turkey - Chart of Accounts' },*/
  ];
}

export class SetupWizard extends Doc {
  fiscalYearEnd?: Date;
  fiscalYearStart?: Date;
  /**
   * Issue 224: the zone given at setup, if any (not a field: setup stores
   * it in SystemSettings). With the country it decides "today" for the
   * default fiscal year; never the machine's day.
   */
  declare setupTimeZone?: string | null;

  /** Issue 224: today where the new company is, as getFiscalYear takes it. */
  setupDay(): DateTime {
    return DateTime.fromISO(
      setupToday(this.country as string | undefined, this.setupTimeZone)
    );
  }

  formulas: FormulaMap = {
    fiscalYearStart: {
      formula: (fieldname?: string) => {
        if (
          fieldname === 'fiscalYearEnd' &&
          this.fiscalYearEnd &&
          !this.fiscalYearStart
        ) {
          return DateTime.fromJSDate(this.fiscalYearEnd)
            .minus({ years: 1 })
            .plus({ days: 1 })
            .toJSDate();
        }

        // Pacioli (core-task r8, ui-verify r17 note 1): setting the end
        // keeps a start already given. Upstream fell through to the
        // country's default here, so a Vietnam company given 2026-04-01 …
        // 2027-03-31 was stored from 2026-01-01: a 15-month year.
        if (fieldname === 'fiscalYearEnd') {
          return;
        }

        if (!this.country) {
          return;
        }

        const countryInfo = getCountryInfo();
        const fyStart =
          countryInfo[this.country as string]?.fiscal_year_start ?? '';
        return getFiscalYear(fyStart, true, this.setupDay());
      },
      dependsOn: ['country', 'fiscalYearEnd'],
    },
    fiscalYearEnd: {
      formula: (fieldname?: string) => {
        // Pacioli (core-task r8): the end follows a start that is set, so
        // the year stays one year long (upstream kept an end already there).
        if (fieldname === 'fiscalYearStart' && this.fiscalYearStart) {
          return DateTime.fromJSDate(this.fiscalYearStart)
            .plus({ years: 1 })
            .minus({ days: 1 })
            .toJSDate();
        }

        if (!this.country) {
          return;
        }

        // Pacioli (Spike 04 r2, lead item 8): the end is start + 1 year − 1
        // day when the country gives a start, so a February end (South
        // Africa, 03-01 … 02-28) cannot fall in the wrong year or miss 02-29.
        const countryInfo = getCountryInfo();
        const info = countryInfo[this.country as string];
        const start = getFiscalYear(
          info?.fiscal_year_start ?? '',
          true,
          this.setupDay()
        );
        if (start) {
          return DateTime.fromJSDate(start)
            .plus({ years: 1 })
            .minus({ days: 1 })
            .toJSDate();
        }

        return getFiscalYear(
          info?.fiscal_year_end ?? '',
          false,
          this.setupDay()
        );
      },
      dependsOn: ['country', 'fiscalYearStart'],
    },
    currency: {
      formula: () => {
        const country = this.get('country');
        if (typeof country !== 'string') {
          return;
        }

        const countryInfo = getCountryInfo();
        const { code } = countryInfo[country] ?? {};
        if (!code) {
          return;
        }

        const currencyList = getCurrencyList();
        const currency = currencyList.find(
          ({ countryCode }) => countryCode === code
        );

        if (currency === undefined) {
          return currencyList[0].name;
        }

        return currency.name;
      },
      dependsOn: ['country'],
    },
    chartOfAccounts: {
      formula: () => {
        const country = this.get('country') as string | undefined;
        if (country === undefined) {
          return;
        }

        const countryInfo = getCountryInfo();
        const code = countryInfo[country]?.code;
        if (!code) {
          return;
        }
        const coaList = getCOAList();
        const coa = coaList.find(
          ({ countryCode, optional }) => countryCode === code && !optional
        );
        return coa?.name ?? coaList[0].name;
      },
      dependsOn: ['country'],
    },
  };

  validations: ValidationMap = {
    email: validateEmail,
  };

  static lists: ListsMap = {
    country: () => Object.keys(getCountryInfo()),
    currency: () => getCurrencyList().map(({ name }) => name),
    chartOfAccounts: () => getCOAList().map(({ name }) => name),
  };
}
