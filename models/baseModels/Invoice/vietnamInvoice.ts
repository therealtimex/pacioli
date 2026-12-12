/**
 * Pacioli (Spike 04 r2, lead decisions 2–4): Vietnamese invoices.
 *
 * - VAT per rate (decision 3a): a Vietnam company's invoice has one tax row
 *   per account **and rate**, each rounded on its own, as the e-invoice
 *   prints it. Elsewhere upstream's one row per account stays.
 * - Stated VAT (decision 3b–d, any company): a tax row may carry
 *   `statedAmount`, the VAT printed on the e-invoice for that row. It is
 *   accepted when `|stated − computed| ≤ n` minor units, where `computed`
 *   is the row's amount rounded as above and `n` the number of invoice
 *   lines at that rate (one minor unit of rounding per line, as an e-invoice
 *   that rounds per line can differ). The row then posts the stated amount
 *   exactly (0 means not stated: a Currency field defaults to 0). A stated
 *   amount for a row the items do not produce, or out of
 *   bounds, is refused (`STATED_VAT_NO_ROW`, `STATED_VAT_OUT_OF_BOUNDS`).
 *   On a return (negative amounts) a positive stated amount is read as a
 *   magnitude. Submitted invoices keep their tax rows (keepsStoredAmounts),
 *   so the stated amount is never recomputed.
 * - Foreign basis (lead addendum to decision 3): a stated amount may carry
 *   the invoice's foreign pricing (`foreignNet`, `foreignCurrency`,
 *   `foreignExchangeRate`); then it is bounded by that instead (applyForeignBasis).
 * - Invoice-level discount before tax (decision 2; #122, lead L-4): spread
 *   into the lines' VAT base and netted into the lines' amounts (taxBase.ts,
 *   Invoice.getPostedLineAmounts). Only a credit note for part of such an
 *   invoice is still refused (`VN_INVOICE_DISCOUNT_BEFORE_TAX`), until
 *   #125's return change is in.
 * - Line discounts (decision 4): for a Vietnam company a line's discount
 *   before tax reduces the amount posted to the line's account (revenue or
 *   cost); there is no discount row for it. Only a discount after tax still
 *   posts to `AccountingSettings.discountAccount`.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import type { Money } from 'pesa';
import { getCurrencyMinorUnit, roundHalfAwayFromZero } from 'utils/currency';

export class InvoiceTaxError extends ValidationError {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = 'InvoiceTaxError';
  }
}

export function isVietnamCompany(fyo: Fyo): boolean {
  return fyo.singles.SystemSettings?.countryCode === 'vn';
}

/** The key a tax row is grouped by: account, and rate for Vietnam. */
export function taxRowKey(perRate: boolean, account: string, rate: number) {
  return perRate ? `${account}\u0000${String(rate)}` : account;
}

/** A stated-VAT problem; `code` is the error code it is refused with. */
export type StatedTaxError = {
  code: string;
  message: string;
  /** The tax row (taxRowKey) it is about, when there is one. */
  key?: string;
};

/**
 * The foreign basis of a stated VAT amount (lead addendum to decision 3):
 * the invoice is priced in `currency`, and the supplier computed VAT in that
 * currency on `foreignNet`, rounded it to the currency's minor unit, and
 * converted it at `exchangeRate` (company currency per unit), all as printed
 * on the invoice. The invoice, its payable and the ledger stay in the
 * company currency; Pacioli picks no rate.
 */
export type ForeignBasis = {
  foreignNet: number;
  currency: string;
  exchangeRate: number;
};

export type StatedTaxRow = {
  account: string;
  rate: number;
  /** Undefined when only a basis is given (refused). */
  stated?: Money;
  basis?: ForeignBasis;
  /** Why the basis as given is incomplete or invalid. */
  basisError?: string;
  /** The basis fields as given, kept on the row (valid or not). */
  basisFields?: {
    foreignNet?: number;
    foreignCurrency?: string;
    foreignExchangeRate?: number;
  };
  /** Further rows given for the same account and rate (refused). */
  duplicates?: StatedTaxRow[];
};

function hasValue(value: unknown): boolean {
  return !(
    value === null ||
    value === undefined ||
    value === '' ||
    value === 0 ||
    (typeof value === 'object' && (value as Money).isZero?.())
  );
}

/** The row's foreign basis, an error if it is partial or invalid, or none. */
export function readForeignBasis(
  fyo: Fyo,
  row: Doc
): { basis?: ForeignBasis; error?: string } {
  const {
    foreignNet,
    foreignCurrency: currency,
    foreignExchangeRate: exchangeRate,
  } = row as Doc & {
    foreignNet?: number | null;
    foreignCurrency?: string | null;
    foreignExchangeRate?: number | null;
  };
  const given = [foreignNet, currency, exchangeRate].filter(hasValue).length;
  if (given === 0) {
    return {};
  }

  if (given < 3) {
    return {
      error:
        'a foreign basis needs all of foreignNet, foreignCurrency and foreignExchangeRate',
    };
  }

  const net = Number(foreignNet);
  const rate = Number(exchangeRate);
  const code = String(currency).trim().toUpperCase();
  const companyCurrency = fyo.singles.SystemSettings?.currency;
  if (!(Number.isFinite(net) && net > 0)) {
    return {
      error: `foreignNet must be a positive amount, not ${String(foreignNet)}`,
    };
  }

  if (!(Number.isFinite(rate) && rate > 0)) {
    return {
      error: `foreignExchangeRate must be positive, not ${String(
        exchangeRate
      )}`,
    };
  }

  if (code === companyCurrency) {
    return {
      error: `the basis currency ${code} is the company currency; give no basis`,
    };
  }

  if (!getCurrencyMinorUnit(code)) {
    return { error: `the basis currency ${code} has no known minor unit` };
  }

  return { basis: { foreignNet: net, currency: code, exchangeRate: rate } };
}

/** Stated amounts and foreign bases on the current tax rows, by row key. */
export function statedTaxAmounts(
  fyo: Fyo,
  taxes: Doc[] | undefined,
  perRate: boolean
): Map<string, StatedTaxRow> {
  const out = new Map<string, StatedTaxRow>();
  for (const row of taxes ?? []) {
    const value = row.statedAmount as Money | null | undefined;
    // A Currency field defaults to 0, so 0 means "not stated".
    const stated =
      value === null || value === undefined || value.isZero()
        ? undefined
        : value;
    const { basis, error } = readForeignBasis(fyo, row);
    if (!stated && !basis && !error) {
      continue;
    }

    const basisFields =
      basis || error
        ? {
            foreignNet: row.foreignNet as number,
            foreignCurrency: row.foreignCurrency as string,
            foreignExchangeRate: row.foreignExchangeRate as number,
          }
        : undefined;

    const account = row.account as string;
    const rate = Number(row.rate ?? 0);
    const key = taxRowKey(perRate, account, rate);
    const entry: StatedTaxRow = {
      account,
      rate,
      stated,
      basis,
      basisError: error,
      basisFields,
    };
    // The first row for an account and rate is used; any other is refused
    // (core-verify s04r2 note 2), not silently dropped.
    const first = out.get(key);
    if (first) {
      (first.duplicates ??= []).push(entry);
    } else {
      out.set(key, entry);
    }
  }

  return out;
}

/**
 * The amount a row posts when its stated VAT has a foreign basis. Instead
 * of the per-line bound, two bounds of one company minor unit each:
 *
 * - the row's net (the taxable amount of its lines) is
 *   round(foreignNet × exchangeRate) ± 1;
 * - the stated VAT is round(round(foreignNet × rate%, the currency's minor
 *   unit) × exchangeRate) ± 1.
 *
 * Amounts are compared as magnitudes; on a return the stated amount posts
 * negative. Rounding is half away from zero, as elsewhere.
 */
export function applyForeignBasis(
  fyo: Fyo,
  opts: {
    net: Money;
    computed: Money;
    stated: Money;
    rate: number;
    basis: ForeignBasis;
    decimals: number;
  }
): { amount: Money; errors: StatedTaxError[] } {
  const { net, computed, stated, rate, basis, decimals } = opts;
  const unit = fyo.pesa(1).div(10 ** decimals);
  const foreignDecimals = getCurrencyMinorUnit(basis.currency)!.decimals;
  const xr = String(basis.exchangeRate);
  const foreignNet = fyo.pesa(String(basis.foreignNet));
  const expectedNet = roundHalfAwayFromZero(foreignNet.mul(xr), decimals);
  const foreignVat = roundHalfAwayFromZero(
    foreignNet.mul(rate).div(100),
    foreignDecimals
  );
  const expectedVat = roundHalfAwayFromZero(foreignVat.mul(xr), decimals);
  const show = (m: Money, d = decimals) => m.round(d);
  const what =
    `${String(basis.foreignNet)} ${basis.currency} at ${xr}: ` +
    `net ${show(expectedNet)}, VAT ${show(foreignVat, foreignDecimals)} ` +
    `${basis.currency} = ${show(expectedVat)}`;

  const errors: StatedTaxError[] = [];
  const netDiff = net.abs().sub(expectedNet).abs();
  if (netDiff.gt(unit)) {
    errors.push({
      code: 'STATED_VAT_NET_OUT_OF_BOUNDS',
      message:
        `the lines' net ${show(net.abs())} differs from the foreign basis ` +
        `(${what}) by ${show(netDiff)}, more than ${show(unit)}`,
    });
  }

  const vatDiff = stated.abs().sub(expectedVat).abs();
  if (vatDiff.gt(unit)) {
    errors.push({
      code: 'STATED_VAT_OUT_OF_BOUNDS',
      message:
        `stated ${show(stated.abs())} differs from the foreign basis ` +
        `(${what}) by ${show(vatDiff)}, more than ${show(unit)}`,
    });
  }

  if (errors.length) {
    return { amount: computed, errors };
  }

  const negative = computed.isNegative() || net.isNegative();
  return { amount: negative ? stated.abs().neg() : stated.abs(), errors };
}

/**
 * The amount a row posts, given its computed (rounded) amount, the number
 * of invoice lines at its rate and the stated amount. Returns an error
 * message when the stated amount is out of bounds.
 */
export function applyStatedAmount(
  fyo: Fyo,
  computed: Money,
  stated: Money,
  lines: number,
  decimals: number,
  rate?: number
): { amount: Money; error?: string } {
  const signed =
    computed.isNegative() && stated.isPositive() ? stated.neg() : stated;
  const unit = fyo.pesa(1).div(10 ** decimals);
  // At 0% nothing is rounded, so nothing may differ (core-verify s04r2
  // note 1).
  const bound = rate === 0 ? unit.mul(0) : unit.mul(Math.max(lines, 1));
  const diff = signed.sub(computed).abs();
  if (diff.gt(bound)) {
    const why =
      rate === 0
        ? 'a 0% row has no VAT'
        : `more than ${bound.round(decimals)} (one minor unit per line at ` +
          `this rate, ${lines} line${lines === 1 ? '' : 's'})`;
    return {
      amount: computed,
      error:
        `stated ${signed.round(decimals)} differs from the computed ` +
        `${computed.round(decimals)} by ${diff.round(decimals)}; ${why}`,
    };
  }

  return { amount: signed };
}
