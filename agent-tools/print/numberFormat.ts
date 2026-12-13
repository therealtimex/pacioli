/** Moved to utils/numberFormat.ts (task lr1): remarks in models/ use it too. */
export * from 'utils/numberFormat';

import { AmountStyle, formatAmount } from 'utils/numberFormat';

/**
 * #120 sweep-3a (SG6b-1 verifier S4-4): a rate in percent as stored ("8.5")
 * in the paper's number style, as its amounts and quantities are: a
 * Singapore company's paper says "8.5" in every language, beside "12.50".
 * A whole rate ("9", "0") prints as before.
 */
export function rateText(rate: string | number, style: AmountStyle): string {
  return formatAmount(String(rate), { ...style, decimals: 0 });
}
