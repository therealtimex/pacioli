/**
 * Task lr1: the remark Pacioli writes on a draft (a journal entry's
 * userRemark) is in the company's print language: Vietnam vi, Poland pl,
 * otherwise en, the same rule as prints (utils/printLanguage). Its amounts,
 * dates and percents are formatted for that language.
 *
 * en remarks are unchanged byte for byte (lead, L-3): each site keeps its
 * own en words and formats, and only vi and pl go through here. The vi and
 * pl words are in utils/remarkWords.ts.
 *
 * Only new drafts change. A stored remark is never rewritten, and text an
 * agent or owner wrote (their own remark, a bank line's description) is
 * passed through as written.
 */
import { getCurrencyMinorUnit } from './currency';
import { formatAmount } from './numberFormat';
import { PrintLanguage, printLanguage } from './printLanguage';

export type RemarkLanguage = PrintLanguage;
/** A language other than en: the ones this module formats for. */
export type LocalRemarkLanguage = Exclude<RemarkLanguage, 'en'>;

/**
 * Task en1: en is here for the English copy of a VN or PL company's remark
 * (en-US, as the page's tables show figures). An en company's own remark
 * keeps each site's old formatting (L-3).
 */
const LOCALE: Record<RemarkLanguage, string> = {
  en: 'en-US',
  vi: 'vi-VN',
  pl: 'pl-PL',
};

/** The company's remark language, from AccountingSettings.country. */
export function remarkLanguage(fyo: {
  singles: { AccountingSettings?: unknown };
}): RemarkLanguage {
  const settings = fyo.singles.AccountingSettings as
    | { country?: unknown }
    | null
    | undefined;
  const country = settings?.country;
  return printLanguage(typeof country === 'string' ? country : null);
}

/**
 * Task en1: the languages Pacioli writes a remark in: the company's, then en
 * for its English copy when that's another language.
 */
export function remarkLanguages(fyo: {
  singles: { AccountingSettings?: unknown };
}): RemarkLanguage[] {
  const language = remarkLanguage(fyo);
  return language === 'en' ? ['en'] : [language, 'en'];
}

/** What a draft stores: the remark, and its English copy when there is one. */
export interface RemarkPair {
  userRemark: string;
  remarkEn?: string;
}

/**
 * Task en1: a remark Pacioli writes, in the company's language, and an
 * English copy (`remarkEn`) when the company's language isn't en. `write`
 * gives the text in a language; `enCopy` is true only for that copy, so a
 * site whose en words format figures for the company (fyo.format) can use
 * en forms there instead (remarkAmount('en', …), ISO dates).
 */
export function remarkPair(
  fyo: { singles: { AccountingSettings?: unknown } },
  write: (language: RemarkLanguage, enCopy: boolean) => string
): RemarkPair {
  const language = remarkLanguage(fyo);
  const userRemark = write(language, false);
  if (language === 'en') return { userRemark };
  const remarkEn = write('en', true);
  return remarkEn && remarkEn !== userRemark
    ? { userRemark, remarkEn }
    : { userRemark };
}

/**
 * An amount, from its decimal string ("1200000.00"), at the currency's minor
 * unit: vi "1.200.000" (VND), pl "1 200,50" (PLN). With `code`, the
 * currency's code follows it: vi "2.000,00 USD" (Product/UX p111 R2).
 */
export function remarkAmount(
  language: RemarkLanguage,
  value: string,
  currency: string,
  code = false
): string {
  const decimals = getCurrencyMinorUnit(currency)?.decimals ?? 2;
  const text = formatAmount(value, { locale: LOCALE[language], decimals });
  return code ? `${text} ${currency}` : text;
}

/**
 * A plain number such as an exchange rate ("25400", "25400.5"), grouped
 * for the language and keeping its own decimals: vi "25.400", pl "25 400,5".
 */
export function remarkNumber(language: RemarkLanguage, value: string): string {
  return formatAmount(value, { locale: LOCALE[language], decimals: 0 });
}

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})/;
const ISO_MONTH = /^(\d{4})-(\d{2})$/;

/** A day ("2026-11-02"): vi "02/11/2026", pl "02.11.2026", en ISO. */
export function remarkDate(language: RemarkLanguage, iso: string): string {
  const m = ISO_DAY.exec(iso.trim());
  if (!m) return iso;
  const [, y, mo, d] = m;
  if (language === 'en') return `${y}-${mo}-${d}`;
  return language === 'vi' ? `${d}/${mo}/${y}` : `${d}.${mo}.${y}`;
}

/** A month ("2026-11"): vi "11/2026", pl "11.2026"; anything else as is. */
export function remarkMonth(
  language: LocalRemarkLanguage,
  month: string
): string {
  const m = ISO_MONTH.exec(month.trim());
  if (!m) return month;
  const [, y, mo] = m;
  return language === 'vi' ? `${mo}/${y}` : `${mo}.${y}`;
}

/** A percent written with a decimal point ("30.5%"): "30,5%" in vi and pl. */
export function remarkPercent(
  _language: LocalRemarkLanguage,
  percent: string
): string {
  return percent.replace(/(\d)\.(\d)/g, '$1,$2');
}
