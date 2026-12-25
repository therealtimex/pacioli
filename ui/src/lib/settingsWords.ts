/** Settings' values in words: on its rows, in its log and on a person's own device. */
import { amt } from './format';
import { toUnits } from './money';
import { zoneWords } from './zone';

type Tr = (key: string, params?: Record<string, string | number>) => string;

/** A threshold in words: none, 0 (every positive total), or above an amount. */
export function thresholdWords(v: unknown, t: Tr, currency: string): string {
  if (v === null || v === undefined || v === '')
    return t('settings.threshold.none');
  if (toUnits(v as string) === 0n) return t('settings.threshold.zero');
  return t('settings.threshold.above', {
    amount: amt(v as string, currency || null),
  });
}

/** A time zone, with where it came from. */
export function zoneState(
  zone: unknown,
  source: unknown,
  t: Tr,
  lang: string
): string {
  if (typeof zone !== 'string' || !zone) return '—';
  if (source === 'fallback') return t('settings.zone.fallbackWords');
  const words = zoneWords(zone, lang);
  return source === 'country'
    ? t('settings.zone.fromCountry', { zone: words })
    : words;
}
