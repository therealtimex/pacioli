/**
 * Pacioli approval UI: translation. Each language is one file in
 * ui/src/locales/ (listed in locales/index.ts); English is the reference.
 * Every label goes through `translate(lang, key, params)`.
 *
 * A key a language lacks falls back to English (then to the key itself),
 * with a console warning in development only (`yarn ui:dev`); the build
 * stays quiet. The test in ui/tests (testApprovalUi, "ui i18n") fails first:
 * every language must have every key, the same {placeholders} as English,
 * and exactly its own plural forms.
 */
import { LANGUAGES, LANGS, pack } from '../locales';
import type { Lang } from '../locales';

export { LANGS, LANGUAGES };
export type { Lang };

type Table = Record<string, string>;

export const TABLES = Object.fromEntries(
  LANGUAGES.map((l) => [l.code, l.messages])
) as Record<Lang, Table>;

const en = TABLES.en;

declare const __PACIOLI_DEV__: boolean | undefined;
/** Warn about a missing key: on under the dev server (vite.config.mjs). */
export const i18nDev = {
  warn: typeof __PACIOLI_DEV__ !== 'undefined' && __PACIOLI_DEV__ === true,
};
const warned = new Set<string>();

function lookup(lang: Lang, key: string): string {
  const own = TABLES[lang]?.[key];
  if (own !== undefined) return own;
  if (i18nDev.warn && lang !== 'en' && !warned.has(`${lang}:${key}`)) {
    warned.add(`${lang}:${key}`);
    // The one intended console output: development only (i18nDev).
    // eslint-disable-next-line no-console
    console.warn(`[i18n] ${lang}: no "${key}", showing English`);
  }
  return en[key] ?? key;
}

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * A calendar date (YYYY-MM-DD) the language's way: unchanged where the
 * language keeps ISO dates (English, Vietnamese), else by its locale
 * ("28.11.2026" in Polish). Anything else is returned as it is, a day that
 * isn't on the calendar too: "2026-02-30" stays as typed, never rolled over
 * to 2 March (task w1215, Product/UX ask 1).
 */
export function formatDay(lang: string, iso: string): string {
  const m = ISO_DAY.exec(iso);
  const p = pack(lang);
  if (!m || p.dates === 'iso') return iso;
  const day = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (
    day.getUTCFullYear() !== Number(m[1]) ||
    day.getUTCMonth() !== Number(m[2]) - 1 ||
    day.getUTCDate() !== Number(m[3])
  )
    return iso;
  return new Intl.DateTimeFormat(p.locale, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(day);
}

/** A label with its {placeholders} filled; a date parameter is written the
 *  language's way (formatDay). */
export function translate(
  lang: Lang,
  key: string,
  params: Record<string, string | number> = {}
): string {
  return wholeBookNames(
    lookup(lang, key).replace(/\{(\w+)\}/g, (m, name: string) =>
      name in params ? formatDay(lang, String(params[name])) : m
    )
  );
}

/** U+2060 WORD JOINER: no line break on either side of it. */
export const WORD_JOINER = '\u2060';
/**
 * A Vietnamese book's code: S2c-HKD, S1-DNSN (the only list); not inside
 * a book id ("VN-S2a-HKD"), which stays as it is.
 */
const BOOK_CODE = /(?<![\w-])(S\d+[a-z]?)-(HKD|DNSN)\b/g;

/**
 * task hh6 (hh4 follow-up 13, Product/UX hh4 ask 3 S4): a book's code
 * ("S2c-HKD") never breaks at its hyphen; word joiners on both sides keep
 * it whole on a narrow line. For the words shown only: the book ids in
 * data and URLs are never passed through it.
 */
export function wholeBookNames(text: string): string {
  return text.replace(BOOK_CODE, `$1${WORD_JOINER}-${WORD_JOINER}$2`);
}

/**
 * A count with its noun, by the language's plural rules: `{key}.one`,
 * `{key}.few`, `{key}.many`, `{key}.other` (the CLDR categories its locale
 * has). Vietnamese has one form, so it gives `.other` only; Polish four.
 */
export function translateCount(
  lang: Lang,
  key: string,
  count: number,
  params: Record<string, string | number> = {}
): string {
  const form = new Intl.PluralRules(pack(lang).locale).select(count);
  return translate(lang, `${key}.${form}`, { ...params, count });
}
