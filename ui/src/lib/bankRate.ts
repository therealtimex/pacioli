/**
 * Pacioli (issue 276): a đồng document's rate on books kept in another
 * currency, the way the bank prints it. It is stored as the books' currency
 * for one đồng (0.00003937007874015748), which nobody can check against the
 * bank's paper; shown, it is "25,400 VND for 1 USD". Every other rate, and
 * one that no printed rate gives (0.000039), is shown as the number it is.
 */
import { num } from './format';
import { t } from './session';

/** The đồng for one, when `rate` is 1 over it (as the core's printedRate). */
export function printedRate(rate: unknown): string | null {
  const stored = Number(rate ?? 0);
  if (!(stored > 0)) return null;
  const printed = (1 / stored).toFixed(6);
  if (!(Number(printed) > 0) || 1 / Number(printed) !== stored) return null;
  return printed.replace(/\.?0+$/, '');
}

/** A document's rate in words or as a number; '' for none. */
export function shownRate(
  rate: unknown,
  currency: string | null | undefined,
  booksCurrency: string | null | undefined
): string {
  const printed =
    currency === 'VND' && booksCurrency && booksCurrency !== 'VND'
      ? printedRate(rate)
      : null;
  return printed
    ? t('rate.dongFor', { rate: num(printed), currency: booksCurrency! })
    : num(rate);
}
