/**
 * Pacioli #168 (task cur2): the one check on the currency a new company is
 * created with, after the PACIOLI_* variables are applied. Every way a
 * company is made (the server's start, the setup page, a further company)
 * reaches server/core.ts resolveSetupWizardOptions, which calls this. An
 * existing company is opened, never set up, so it is never checked here.
 *
 * Kept apart from companySetup.ts so core.ts can use it without an import
 * cycle (companySetup.ts imports core.ts).
 */
import { getCountryInfo } from 'utils/misc';
import withdrawn from '../fixtures/withdrawnCurrencies.json';

interface WithdrawnEntry {
  country: string;
  replacedBy: string;
  /** YYYY-MM, from ISO 4217 List Three. */
  withdrawn: string;
  replacedDirectly?: boolean;
}

const WITHDRAWN = withdrawn.withdrawnCurrencies as Record<
  string,
  WithdrawnEntry | undefined
>;

/** For the setup page's own words (ui/src/lib/setup.ts). */
export interface WithdrawnCurrency {
  code: string;
  country: string;
  replacedBy: string;
  /** YYYY-MM */
  since: string;
  euro: boolean;
}

export interface CurrencyRefusal {
  message: string;
  withdrawn?: WithdrawnCurrency;
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** The currencies setup accepts: those of the countries it knows. */
export function knownCurrencies(): Set<string> {
  const out = new Set<string>();
  for (const info of Object.values(getCountryInfo())) {
    const currency = (info as { currency?: unknown } | undefined)?.currency;
    if (typeof currency === 'string' && currency) out.add(currency);
  }
  return out;
}

/** A code countryInfo gave new companies before it was withdrawn, or null. */
export function withdrawnCurrency(code: string): WithdrawnCurrency | null {
  const key = code.trim().toUpperCase();
  const old = WITHDRAWN[key];
  if (!old) return null;
  return {
    code: key,
    country: old.country,
    replacedBy: old.replacedBy,
    since: old.withdrawn,
    euro: old.replacedBy === 'EUR',
  };
}

/**
 * #168: why setup refuses a code countryInfo gave new companies before it
 * was withdrawn (fixtures/withdrawnCurrencies.json), or null for any other
 * code. Companies set up with one keep it; only new ones are refused.
 */
export function withdrawnCurrencyRefusal(code: string): string | null {
  const old = WITHDRAWN[code.trim().toUpperCase()];
  if (!old) return null;
  const [year, month] = old.withdrawn.split('-');
  const when = `${MONTHS[Number(month) - 1]} ${year}`;
  const quoted = `"${code.trim()}"`;
  if (old.replacedBy === 'EUR') {
    return `${quoted} is no longer in use: ${old.country} has used the euro (EUR) since ${when}. Choose EUR.`;
  }
  // Verifier v1 S3: ZWD's successor came years later, after other codes.
  if (old.replacedDirectly === false) {
    return `${quoted} is no longer in use: it was withdrawn in ${when}, and ${old.country} now uses ${old.replacedBy}. Choose ${old.replacedBy}.`;
  }
  return `${quoted} is no longer in use: it was withdrawn in ${when} and replaced by ${old.replacedBy}. Choose ${old.replacedBy}.`;
}

/**
 * Why a new company of `country` can't be created in `currency` (the
 * effective one: the page's, else the variable's), or null when it can.
 * A withdrawn code names its replacement; an unknown code is refused; no
 * code for a country with no currency of its own is refused (it fell back
 * silently: the setup wizard's first listed currency, AFN, at a start).
 */
export function setupCurrencyRefusal(
  country: string | undefined,
  currency: string | undefined | null
): CurrencyRefusal | null {
  const code = typeof currency === 'string' ? currency.trim() : '';
  if (code) {
    const old = withdrawnCurrency(code);
    if (old) {
      return { message: withdrawnCurrencyRefusal(code)!, withdrawn: old };
    }
    if (!knownCurrencies().has(code)) {
      return {
        message: `"${code}" is not a currency setup knows (a 3-letter ISO code of one of the countries offered, e.g. VND, USD)`,
      };
    }
    return null;
  }
  const info = country
    ? (getCountryInfo()[country] as { currency?: unknown } | undefined)
    : undefined;
  // An unknown country is refused elsewhere, as before.
  if (!info) return null;
  if (typeof info.currency === 'string' && info.currency) return null;
  return {
    message: `is required: ${String(
      country
    )} has no currency of its own. Give a three-letter code.`,
  };
}
