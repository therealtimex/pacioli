/**
 * Pacioli headless server: configuration from environment variables.
 *
 * See server/README.md for the full list.
 */
import path from 'path';
import type { CompanySetupMode } from './companySetup';
import type { NewCompanyOptions } from './core';

export const DEFAULT_PORT = 7430;
export const DEFAULT_DB_PATH = path.join('.pacioli', 'pacioli.books.db');

/** The server only ever binds to loopback. Not configurable on purpose. */
export const HOST = '127.0.0.1';

export interface ServerConfig {
  host: typeof HOST;
  port: number;
  dbPath: string;
  newCompany: NewCompanyOptions;
  /**
   * #25: "env" (default) creates a missing company from PACIOLI_* at start;
   * "page" starts without one and waits for POST /api/setup/company.
   */
  companySetup: CompanySetupMode;
}

export function readConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  return {
    host: HOST,
    port: parsePort(env.PACIOLI_PORT),
    dbPath: resolveDbPath(env.PACIOLI_DB),
    newCompany: readNewCompanyOptions(env),
    companySetup: parseCompanySetup(env.PACIOLI_COMPANY_SETUP),
  };
}

function parseCompanySetup(value: string | undefined): CompanySetupMode {
  const v = value?.trim().toLowerCase();
  if (!v || v === 'env') return 'env';
  if (v === 'page') return 'page';
  throw new Error(
    `PACIOLI_COMPANY_SETUP must be "env" or "page", got "${String(value)}"`
  );
}

export function resolveDbPath(value: string | undefined): string {
  const raw = value?.trim() || DEFAULT_DB_PATH;
  if (raw === ':memory:') {
    return raw;
  }

  return path.resolve(raw);
}

function parsePort(value: string | undefined): number {
  if (value === undefined || value.trim() === '') {
    return DEFAULT_PORT;
  }

  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`PACIOLI_PORT must be an integer 0-65535, got "${value}"`);
  }

  return port;
}

function readNewCompanyOptions(env: NodeJS.ProcessEnv): NewCompanyOptions {
  const options: NewCompanyOptions = {};
  const map: [keyof NewCompanyOptions, string][] = [
    ['companyName', 'PACIOLI_COMPANY_NAME'],
    ['country', 'PACIOLI_COUNTRY'],
    ['currency', 'PACIOLI_CURRENCY'],
    ['fullname', 'PACIOLI_FULLNAME'],
    ['email', 'PACIOLI_EMAIL'],
    ['bankName', 'PACIOLI_BANK_NAME'],
    ['fiscalYearStart', 'PACIOLI_FISCAL_YEAR_START'],
    ['fiscalYearEnd', 'PACIOLI_FISCAL_YEAR_END'],
    ['chartOfAccounts', 'PACIOLI_CHART_OF_ACCOUNTS'],
    // #107/#98 (core r95): the organization's type; it decides the chart.
    ['organizationType', 'PACIOLI_ORGANIZATION_TYPE'],
  ];

  for (const [key, name] of map) {
    const value = env[name]?.trim();
    if (value) {
      options[key] = value;
    }
  }

  return options;
}
