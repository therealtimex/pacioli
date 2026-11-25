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
 * - Invoice-level discount before tax (decision 2): refused for a Vietnam
 *   company (`VN_INVOICE_DISCOUNT_BEFORE_TAX`); use line discounts, which
 *   reduce the VAT base.
 * - Line discounts (decision 4): for a Vietnam company a line's discount
 *   before tax reduces the amount posted to the line's account (revenue or
 *   cost); there is no discount row for it. Only a discount after tax still
 *   posts to `AccountingSettings.discountAccount`.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import type { Money } from 'pesa';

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

/** Stated amounts on the current tax rows, by row key. */
export function statedTaxAmounts(
  taxes: Doc[] | undefined,
  perRate: boolean
): Map<string, { account: string; rate: number; stated: Money }> {
  const out = new Map<
    string,
    { account: string; rate: number; stated: Money }
  >();
  for (const row of taxes ?? []) {
    const stated = row.statedAmount as Money | null | undefined;
    // A Currency field defaults to 0, so 0 means "not stated".
    if (stated === null || stated === undefined || stated.isZero()) {
      continue;
    }

    const account = row.account as string;
    const rate = Number(row.rate ?? 0);
    out.set(taxRowKey(perRate, account, rate), { account, rate, stated });
  }

  return out;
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
  decimals: number
): { amount: Money; error?: string } {
  const signed =
    computed.isNegative() && stated.isPositive() ? stated.neg() : stated;
  const unit = fyo.pesa(1).div(10 ** decimals);
  const bound = unit.mul(Math.max(lines, 1));
  const diff = signed.sub(computed).abs();
  if (diff.gt(bound)) {
    return {
      amount: computed,
      error:
        `stated ${signed.round(decimals)} differs from the computed ` +
        `${computed.round(decimals)} by ${diff.round(decimals)}, more than ` +
        `${bound.round(decimals)} (one minor unit per line at this rate, ` +
        `${lines} line${lines === 1 ? '' : 's'})`,
    };
  }

  return { amount: signed };
}
