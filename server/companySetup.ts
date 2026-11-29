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
import { getCOAList } from 'models/baseModels/SetupWizard/SetupWizard';
import { getCountryInfo } from 'utils/misc';
import {
  CoreInfo,
  initCore,
  isCoreReady,
  NewCompanyOptions,
  SetupInputError,
  statedFiscalYear,
} from './core';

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

/** getFyo for those routes: throws setupRequiredError while setup waits. */
export function fyoOrSetupRequired<T>(get: () => T | null): T | null {
  if (companySetupPending()) throw setupRequiredError();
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
  charts: string[];
  defaultChart: string;
}

/** The countries the setup offers, each with its defaults and charts. */
export function offeredCountries(): OfferedCountry[] {
  const info = getCountryInfo();
  const charts = getCOAList().map((c) => ({
    name: String(c.name),
    code: c.countryCode,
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
        dateFormat:
          typeof c.date_format === 'string' && c.date_format
            ? c.date_format
            : null,
        charts: [...own.map((x) => x.name), standard],
        defaultChart: own[0]?.name ?? standard,
      };
    });
}

export interface CompanySetupInput {
  companyName?: unknown;
  country?: unknown;
  currency?: unknown;
  fiscalYearStart?: unknown;
  fiscalYearEnd?: unknown;
  chartOfAccounts?: unknown;
}

const FIELDS = [
  'companyName',
  'country',
  'currency',
  'fiscalYearStart',
  'fiscalYearEnd',
  'chartOfAccounts',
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
  const currency = text('currency', 10);
  if (currency && !/^[A-Z]{3}$/.test(currency)) {
    throw new CompanySetupFieldError(
      'currency',
      'must be a 3-letter ISO code, e.g. VND'
    );
  }
  const chart = text('chartOfAccounts', 200);
  if (chart && !country.charts.includes(chart)) {
    throw new CompanySetupFieldError(
      'chartOfAccounts',
      `"${chart}" is not offered for ${country.name} (${country.charts.join(
        ', '
      )})`
    );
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

  return {
    companyName,
    country: country.name,
    ...(currency ? { currency } : {}),
    ...(chart ? { chartOfAccounts: chart } : {}),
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
): Promise<CoreInfo> {
  if (!pending || isCoreReady()) {
    throw new CompanyExistsError();
  }
  const { dbPath, defaults } = pending;
  // The page's choices win; PACIOLI_* fill the rest (e.g. fullname). A
  // stated year from the variables does not mix with the page's country.
  const { fiscalYearStart, fiscalYearEnd, ...rest } = defaults;
  const fromEnv =
    options.fiscalYearStart || options.fiscalYearEnd
      ? rest
      : { ...rest, fiscalYearStart, fiscalYearEnd };
  const info = await initCore({
    dbPath,
    newCompany: { ...fromEnv, ...options },
  });
  pending = null;
  return info;
}

export class CompanyExistsError extends Error {
  constructor() {
    super('A company exists: setup creates it once.');
    this.name = 'CompanyExistsError';
  }
}
