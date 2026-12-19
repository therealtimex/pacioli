/**
 * Pacioli: currency minor units and rounding to them (Spike 02 / WP1.1).
 *
 * The minor unit of a currency is its ISO 4217 exponent (JPY 0, USD 2,
 * KWD 3), read from the checked-in table `fixtures/iso4217MinorUnits.json`.
 * Only a currency that is not in that table falls back to
 * `currency_fraction_units` in `fixtures/countryInfo.json` (100 → 2), then
 * in `fixtures/withdrawnCurrencies.json`: the codes countryInfo gave new
 * companies before task cur1 (#168), which companies set up with one keep
 * (BGN 2 decimals, as before; MRO and STD unrounded, as before).
 *
 * Not used on purpose:
 * - `smallest_currency_fraction_value` (cash rounding, e.g. CHF 0.05);
 * - `Intl.NumberFormat` digits: ICU returns display/cash digits that differ
 *   from ISO 4217 for IDR, HUF and others;
 * - `currency_fraction_units` for listed currencies: the fixture gives JPY 100.
 *
 * Pure: no fyo, no DB. Safe to import from the server and agent tools.
 */
import type { Money } from 'pesa';
import countryInfo from '../fixtures/countryInfo.json';
import iso4217 from '../fixtures/iso4217MinorUnits.json';
import withdrawn from '../fixtures/withdrawnCurrencies.json';

export type MinorUnitSource = 'iso4217' | 'countryInfo';

export interface CurrencyMinorUnit {
  /** Number of decimal places of the minor unit (JPY 0, USD 2, KWD 3). */
  decimals: number;
  /** 10 ** decimals: minor units per major unit (JPY 1, USD 100, KWD 1000). */
  fractionUnits: number;
  source: MinorUnitSource;
}

const isoMinorUnits = iso4217.minorUnits as Record<string, number>;

let fixtureFractionUnits: Record<string, number> | undefined;

function getFixtureFractionUnits(): Record<string, number> {
  if (fixtureFractionUnits) {
    return fixtureFractionUnits;
  }

  fixtureFractionUnits = {};
  const info = countryInfo as Record<
    string,
    { currency?: string; currency_fraction_units?: number }
  >;

  for (const country of Object.values(info)) {
    const { currency, currency_fraction_units: units } = country;
    if (!currency || typeof units !== 'number') {
      continue;
    }

    fixtureFractionUnits[currency] ??= units;
  }

  // #168: a withdrawn code keeps the unit countryInfo gave it.
  const old = withdrawn.withdrawnCurrencies as Record<
    string,
    { currency_fraction_units?: number }
  >;
  for (const [currency, { currency_fraction_units: units }] of Object.entries(
    old
  )) {
    if (typeof units !== 'number') continue;
    fixtureFractionUnits[currency] ??= units;
  }

  return fixtureFractionUnits;
}

/**
 * Minor unit of `currency` (ISO 4217 code).
 *
 * Returns `undefined` when the currency is in neither source or the fixture
 * gives a unit that is not a power of ten (e.g. MRO 5): the caller then
 * applies no rounding (current behaviour).
 */
export function getCurrencyMinorUnit(
  currency: string | undefined | null
): CurrencyMinorUnit | undefined {
  if (!currency) {
    return undefined;
  }

  const code = currency.trim().toUpperCase();
  const isoDecimals = isoMinorUnits[code];
  if (typeof isoDecimals === 'number') {
    return {
      decimals: isoDecimals,
      fractionUnits: 10 ** isoDecimals,
      source: 'iso4217',
    };
  }

  const units = getFixtureFractionUnits()[code];
  if (typeof units !== 'number' || units < 1) {
    return undefined;
  }

  const decimals = Math.round(Math.log10(units));
  if (10 ** decimals !== units) {
    return undefined;
  }

  return { decimals, fractionUnits: units, source: 'countryInfo' };
}

/**
 * Round `amount` to `decimals` places, half away from zero
 * (2.5 → 3, -2.5 → -3, 0.125 → 0.13 at 2 dp).
 *
 * pesa's own `clip`/`round` use banker's rounding by default and round
 * negative halves towards zero, so neither is used directly.
 */
export function roundHalfAwayFromZero(amount: Money, decimals: number): Money {
  const magnitude = amount.abs().preciseNumber.round(decimals, false);
  const rounded = amount.mul(0).add(magnitude);
  return amount.isNegative() ? rounded.neg() : rounded;
}

/** True if `amount` is a whole number of minor units at `decimals` places. */
export function isWholeMinorUnits(amount: Money, decimals: number): boolean {
  return amount.eq(roundHalfAwayFromZero(amount, decimals));
}

/**
 * Pacioli #168 (task cur2): a code countryInfo gave new companies before it
 * was withdrawn (fixtures/withdrawnCurrencies.json), as the setup page's
 * refusal, Home's and Settings' note and the agent's company read name it.
 */
export interface WithdrawnCurrency {
  code: string;
  /** The country that used it, as countryInfo names it. */
  country: string;
  /**
   * Sweep 12-19 (cur2 FU 5): its ISO code (countryInfo's, lower case), so a
   * page names the country in its own language.
   */
  countryCode?: string;
  replacedBy: string;
  /** YYYY-MM, from ISO 4217 List Three. */
  since: string;
  euro: boolean;
}

/** The withdrawn code `code` is, or null for any other code. */
export function withdrawnCurrency(code: string): WithdrawnCurrency | null {
  const key = code.trim().toUpperCase();
  const old = (
    withdrawn.withdrawnCurrencies as Record<
      string,
      { country: string; replacedBy: string; withdrawn: string } | undefined
    >
  )[key];
  if (!old) return null;
  const countryCode = (
    countryInfo as Record<string, { code?: unknown } | undefined>
  )[old.country]?.code;
  return {
    code: key,
    country: old.country,
    ...(typeof countryCode === 'string' ? { countryCode } : {}),
    replacedBy: old.replacedBy,
    since: old.withdrawn,
    euro: old.replacedBy === 'EUR',
  };
}
