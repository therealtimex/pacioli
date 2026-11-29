/**
 * A language of the approval UI: one file per language in this folder,
 * listed in ./index.ts. ui/README.md, "How to add a language", says how to
 * add one; testI18n (in ui/tests/testApprovalUi.spec.ts) checks each.
 */
export interface LanguagePack<Code extends string = string> {
  /** BCP 47 language code, as stored in the picker (`pl`). */
  code: Code;
  /** The language's name in itself (`Polski`), as the picker shows it. */
  name: string;
  /** The locale for Intl: plural rules, month names, compact numbers. */
  locale: string;
  /** How far the messages have been checked by a native speaker. */
  review: 'native' | 'machine-assisted, needs native review';
  /** Amounts: thousands separator, decimal mark, and the fewest digits a
   *  number needs before it is grouped (2: "1234" but "12 345"). */
  numbers: { group: string; decimal: string; minimumGroupingDigits: 1 | 2 };
  /** Dates: `iso` keeps YYYY-MM-DD; `locale` writes them the locale's way
   *  ("28.11.2026"). */
  dates: 'iso' | 'locale';
  /** Every key English has (plural keys by this language's own forms). */
  messages: Record<string, string>;
}

/** Keeps the code a literal type, so `Lang` can be derived from the list. */
export function language<Code extends string>(
  pack: LanguagePack<Code>
): LanguagePack<Code> {
  return pack;
}
