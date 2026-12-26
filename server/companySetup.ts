/**
 * Pacioli (#25): creating the company from a setup page instead of from
 * PACIOLI_* variables at start.
 *
 * With PACIOLI_COMPANY_SETUP=page and no company file yet, the server starts
 * without a company: /health says so, the routes that need the books answer
 * 503 setup_required, and POST /api/setup/company creates it, once, with the
 * same defaults as the server's own setup (server/core.ts
 * resolveSetupWizardOptions: currency, fiscal year, chart and date format
 * from the country). The default, PACIOLI_COMPANY_SETUP=env, creates it from
 * the variables at start, as before.
 */
import { AgentToolError } from 'agent-tools/errors';
import { DEFAULT_DATE_FORMAT } from 'fyo/utils/consts';
import { findCOA, getCOAList } from 'models/baseModels/SetupWizard/SetupWizard';
import {
  countryTimeZones,
  countryZoneFor,
  timeZoneName,
  timeZoneRefusal,
} from 'models/companyTimeZone';
import { SG_DATE_FORMAT } from 'regional/sg';
import { VN_DATE_FORMAT } from 'regional/vn';
import path from 'path';
import { getCountryInfo } from 'utils/misc';
import { companyRefusal, whileCompaniesOpen } from './companies';
import { newCompanyHere } from './companyCopyPlace';
import { setAsideKeptRules } from './rulesMemory';
import { openCompanyFolders } from './companyFolders';
import { startWithAgentKeyAlways } from '../agent-tools/agentKeyAlways';
import { runInCompany } from '../agent-tools/companyContext';
import { serialized } from '../agent-tools/invoke';
import { noteApproverKeys } from './approverKeys';
import { companies, mainCompany } from './companies';
import { readAtOpening } from './lastRead';
import {
  CoreInfo,
  initCore,
  isCoreReady,
  NewCompanyOptions,
  SetupInputError,
  statedFiscalYear,
  typedChart,
} from './core';
import {
  defaultOrganizationType,
  offeredOrganizationTypes,
} from 'models/organizationType';

export type CompanySetupMode = 'env' | 'page';

interface Pending {
  dbPath: string;
  /** PACIOLI_* values: used for whatever the page does not give. */
  defaults: NewCompanyOptions;
}

let pending: Pending | null = null;

/** Start without a company: wait for POST /api/setup/company. */
export function awaitCompanySetup(dbPath: string, defaults: NewCompanyOptions) {
  pending = { dbPath, defaults };
}

/** True while the server runs with no company, waiting for the page. */
export function companySetupPending(): boolean {
  return pending !== null && !isCoreReady();
}

/**
 * For the routes that answer in the agent-tools envelope (agent tools, the
 * view, the approver surface): why there are no books yet.
 */
export function setupRequiredError(): AgentToolError {
  return new AgentToolError(
    'SERVICE_UNAVAILABLE',
    'No company yet: the Human creates it on the setup page. Agents cannot; call get_setup_status to see when it exists.',
    { setupRequired: true }
  );
}

/**
 * Issue 234 (RFC 10 §8 C7): main's file refused as a what-if copy, for
 * those routes: 409 CONFLICT with the file, reason, evidence and way out,
 * never "not open yet". Nothing for another company.
 */
export function throwIfCompanyRefused(): void {
  const refused = companyRefusal();
  if (refused)
    throw new AgentToolError('CONFLICT', refused.message, {
      code: refused.code,
      ...refused.details,
    });
}

/** getFyo for those routes: throws setupRequiredError while setup waits. */
export function fyoOrSetupRequired<T>(get: () => T | null): T | null {
  if (companySetupPending()) throw setupRequiredError();
  throwIfCompanyRefused();
  return get();
}

export function resetCompanySetup() {
  pending = null;
}

export interface OfferedCountry {
  name: string;
  code: string;
  currency: string | null;
  /** MM-DD, or null when the country has none (the calendar year then). */
  fiscalYearStart: string | null;
  dateFormat: string | null;
  /**
   * #84: the zone a new company of the country reads from it, or null when
   * it has several (none). Shown only: setup stores a zone only when one
   * is given (lead core2 r106).
   */
  timeZone: string | null;
  /**
   * #84 (lead core2 r105 item 2): the country's own zones (its setup zone
   * first, then countryInfo's), so the page can list them before the rest.
   */
  timeZones: string[];
  charts: string[];
  defaultChart: string;
  /**
   * #107/#98 (core r95): the country's organization types, in order, each
   * with its chart, or `available: false` and the issue bringing its pack.
   */
  organizationTypes: ReturnType<typeof offeredOrganizationTypes>;
  /** The type of the country's default chart; null when it has none. */
  defaultOrganizationType: string | null;
}

/** The countries the setup offers, each with its defaults and charts. */
export function offeredCountries(): OfferedCountry[] {
  const info = getCountryInfo();
  const charts = getCOAList().map((c) => ({
    name: String(c.name),
    code: c.countryCode,
    optional: Boolean(c.optional),
  }));
  const standard = charts[0].name;
  return Object.keys(info)
    .sort((a, b) => a.localeCompare(b))
    .map((name) => {
      const c = info[name] as unknown as Record<string, unknown>;
      const code = String(c.code ?? '');
      const own = charts.filter((x) => x.code && x.code === code);
      return {
        name,
        code,
        currency: typeof c.currency === 'string' ? c.currency : null,
        fiscalYearStart:
          typeof c.fiscal_year_start === 'string' && c.fiscal_year_start
            ? c.fiscal_year_start
            : null,
        // verifier-2 r13 note 1: the format the company will have, not
        // countryInfo's: core applies none of those; Vietnam's and
        // Singapore's regional setups set dd/MM/yyyy (regional/vn.ts,
        // regional/sg.ts).
        dateFormat: storedDateFormat(name),
        timeZone: countryZoneFor(name),
        timeZones: countryTimeZones(code),
        charts: [...own.map((x) => x.name), standard],
        // #89: an optional chart (the US nonprofit one) is offered next
        // to the default, never as it.
        defaultChart: own.find((x) => !x.optional)?.name ?? standard,
        // #107/#98 (core r95): the country's organization types, each with
        // its chart, or the issue that brings its pack; [] for most.
        organizationTypes: offeredOrganizationTypes(code),
        defaultOrganizationType: defaultOrganizationType(
          code,
          own.find((x) => !x.optional)?.name ?? standard
        ),
      };
    });
}

/** The date format a company of this country is created with. */
export function storedDateFormat(country: string): string {
  if (country === 'Vietnam') return VN_DATE_FORMAT;
  // #120 SG1: set by Singapore's regional setup (regional/sg.ts).
  if (country === 'Singapore') return SG_DATE_FORMAT;
  return DEFAULT_DATE_FORMAT;
}

// #168 (task cur2): the currency checks live in ./setupCurrency, called
// once on the effective currency (server/core.ts resolveSetupWizardOptions).
export { knownCurrencies, withdrawnCurrencyRefusal } from './setupCurrency';

export interface CompanySetupInput {
  companyName?: unknown;
  country?: unknown;
  currency?: unknown;
  fiscalYearStart?: unknown;
  fiscalYearEnd?: unknown;
  chartOfAccounts?: unknown;
  timeZone?: unknown;
  organizationType?: unknown;
}

const FIELDS = [
  'companyName',
  'country',
  'currency',
  'fiscalYearStart',
  'fiscalYearEnd',
  'chartOfAccounts',
  'timeZone',
  'organizationType',
] as const;

export class CompanySetupFieldError extends SetupInputError {
  field: string;
  constructor(field: string, message: string) {
    super(`${field}: ${message}`);
    this.field = field;
  }
}

/** The page's input, checked, as NewCompanyOptions (throws with the field). */
export function checkCompanySetupInput(body: unknown): NewCompanyOptions {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new CompanySetupFieldError('body', 'send a JSON object');
  }
  const input = body as Record<string, unknown>;
  for (const key of Object.keys(input)) {
    if (!(FIELDS as readonly string[]).includes(key)) {
      throw new CompanySetupFieldError(
        key,
        `is not a setup field (${FIELDS.join(', ')})`
      );
    }
  }
  const text = (field: typeof FIELDS[number], max: number) => {
    const v = input[field];
    if (v === undefined || v === null) return undefined;
    if (typeof v !== 'string' || !v.trim()) {
      throw new CompanySetupFieldError(field, 'must be a non-empty string');
    }
    if (v.trim().length > max) {
      throw new CompanySetupFieldError(
        field,
        `must be at most ${max} characters`
      );
    }
    return v.trim();
  };

  const companyName = text('companyName', 140);
  if (!companyName) {
    throw new CompanySetupFieldError('companyName', 'is required');
  }
  const countryName = text('country', 100);
  if (!countryName) {
    throw new CompanySetupFieldError('country', 'is required');
  }
  const country = offeredCountries().find((c) => c.name === countryName);
  if (!country) {
    throw new CompanySetupFieldError(
      'country',
      `"${countryName}" is not one of the countries GET /api/setup/company offers`
    );
  }
  // #168 (task cur2): only its shape here. Whether a company can be made
  // in it is checked once on the effective currency, after the PACIOLI_*
  // variables fill a POST that gives none (resolveSetupWizardOptions).
  const currency = text('currency', 10);
  const given = text('chartOfAccounts', 200);
  // #89: a pack's chart by its id ("us-nonprofit") as well as its name.
  const chart = given ? findCOA(given)?.name ?? given : given;
  if (chart && !country.charts.includes(chart)) {
    throw new CompanySetupFieldError(
      'chartOfAccounts',
      `"${given ?? chart}" is not offered for ${
        country.name
      } (${country.charts.join(', ')})`
    );
  }
  // #107/#98 (core r95): the type decides the chart; a chart given with
  // it must be the type's.
  let organizationType: string | undefined;
  let typeChart: string | undefined;
  const typeGiven = input.organizationType;
  if (typeGiven !== undefined && typeGiven !== null) {
    try {
      const typed = typedChart(country.name, typeGiven, chart);
      organizationType = typed?.organizationType;
      typeChart = typed?.chartOfAccounts;
    } catch (e) {
      const message = (e as Error).message;
      throw new CompanySetupFieldError(
        message.startsWith('chartOfAccounts:')
          ? 'chartOfAccounts'
          : 'organizationType',
        message.replace(/^(organizationType|chartOfAccounts): /, '')
      );
    }
  }
  const fiscalYearStart = text('fiscalYearStart', 10);
  const fiscalYearEnd = text('fiscalYearEnd', 10);
  try {
    statedFiscalYear(fiscalYearStart, fiscalYearEnd);
  } catch (e) {
    throw new CompanySetupFieldError(
      fiscalYearStart ? 'fiscalYearStart' : 'fiscalYearEnd',
      (e as Error).message
    );
  }

  // #84 (lead r90 answer 5): optional; kept as the IANA name given, in
  // IANA's spelling, never resolved to an alias.
  const timeZoneGiven = text('timeZone', 64);
  const timeZone = timeZoneGiven ? timeZoneName(timeZoneGiven) : null;
  if (timeZoneGiven && !timeZone) {
    throw new CompanySetupFieldError(
      'timeZone',
      `"${timeZoneGiven}" ${
        timeZoneRefusal(timeZoneGiven) ?? 'is not an IANA time zone'
      }`
    );
  }

  return {
    companyName,
    country: country.name,
    ...(timeZone ? { timeZone } : {}),
    ...(currency ? { currency } : {}),
    ...(chart ? { chartOfAccounts: chart } : {}),
    ...(typeChart ? { chartOfAccounts: typeChart } : {}),
    ...(organizationType ? { organizationType } : {}),
    ...(fiscalYearStart ? { fiscalYearStart } : {}),
    ...(fiscalYearEnd ? { fiscalYearEnd } : {}),
  } as NewCompanyOptions;
}

/**
 * Create the company from the page's input. The caller has checked the
 * caller (the approver token, the claim). Refuses when none is pending.
 */
export async function createCompanyFromSetup(
  options: NewCompanyOptions
): Promise<{ info: CoreInfo; created: NewCompanyOptions }> {
  if (!pending || isCoreReady()) {
    throw new CompanyExistsError();
  }
  const { dbPath } = pending;
  const created = effectiveCompanyOptions(options, pending.defaults);
  // lead r82: one opening, as at a start (server/app.ts).
  const info = await whileCompaniesOpen(async () => {
    const made = await initCore({ dbPath, newCompany: created });
    pending = null;
    // #46 (verifier-2 r45 item 1): the further companies' folders sit beside
    // main's file, as at a start with a company (server/app.ts), so the
    // owner can make one without a restart.
    if (dbPath !== ':memory:') await openCompanyFolders(path.dirname(dbPath));
    setAsideKeptRules(mainCompany().id, dbPath);
    newCompanyHere(mainCompany().id);
    // Milestone v0.4.4 note 2 (agent r173): the new company's key id stored
    // when it is made, as each start does (server/app.ts).
    await noteApproverKeys();
    // Issue 363: a new company's agents always need their key.
    const fyo = mainCompany().fyo();
    if (fyo)
      await runInCompany(mainCompany(), () =>
        serialized(() => startWithAgentKeyAlways(fyo))
      );
    for (const company of companies()) await readAtOpening(company);
    return made;
  });
  return { info, created };
}

/**
 * What the company is created with: the page's choices; then PACIOLI_*
 * values, the country-bound ones (currency, chart, fiscal year) only when
 * the page chose the variables' own country; then the country's defaults,
 * as GET /api/setup/company says. Currency and chart are always explicit,
 * so the answer reports what was installed.
 *
 * verifier-2 r13 item 1: a United States company chosen on the page took
 * PACIOLI_CURRENCY=VND and the TT133 chart meant for a Vietnam setup.
 */
export function effectiveCompanyOptions(
  options: NewCompanyOptions,
  defaults: NewCompanyOptions
): NewCompanyOptions {
  const {
    currency: envCurrency,
    chartOfAccounts: envChart,
    fiscalYearStart: envStart,
    fiscalYearEnd: envEnd,
    country: envCountry,
    organizationType: envType,
    ...personal
  } = defaults;
  const sameCountry = !!envCountry && envCountry === options.country;
  const country = offeredCountries().find((c) => c.name === options.country);
  const envChartFits = !!envChart && !!country?.charts.includes(envChart);
  const yearGiven = !!(options.fiscalYearStart || options.fiscalYearEnd);
  const currency =
    options.currency ??
    (sameCountry ? envCurrency : undefined) ??
    country?.currency ??
    undefined;
  // #107/#98 (core r95): PACIOLI_ORGANIZATION_TYPE is country-bound too,
  // and taken only when the page chose neither a type nor a chart; it
  // decides the chart then (a PACIOLI_CHART_OF_ACCOUNTS beside it must be
  // its own, checked at setup).
  const organizationType =
    options.organizationType ??
    (sameCountry && !options.chartOfAccounts ? envType : undefined) ??
    undefined;
  const typeFromEnv = !options.organizationType && !!organizationType;
  const chartOfAccounts =
    options.chartOfAccounts ??
    (sameCountry && envChartFits ? envChart : undefined) ??
    (typeFromEnv || options.organizationType
      ? offeredOrganizationTypes(country?.code ?? '').find(
          (x) => x.value === organizationType
        )?.chartOfAccounts ?? undefined
      : undefined) ??
    country?.defaultChart;
  return {
    ...personal,
    ...options,
    ...(organizationType ? { organizationType } : {}),
    ...(currency ? { currency } : {}),
    ...(chartOfAccounts ? { chartOfAccounts } : {}),
    ...(!yearGiven && sameCountry && (envStart || envEnd)
      ? {
          ...(envStart ? { fiscalYearStart: envStart } : {}),
          ...(envEnd ? { fiscalYearEnd: envEnd } : {}),
        }
      : {}),
  };
}

export class CompanyExistsError extends Error {
  constructor() {
    super('A company exists: setup creates it once.');
    this.name = 'CompanyExistsError';
  }
}
