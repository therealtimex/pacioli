/**
 * Every language the build has, in the picker's order. To add one, write
 * its file next to these (ui/README.md, "How to add a language") and list
 * it here: nothing else in the UI names a language.
 */
import en from './en';
import vi from './vi';
import pl from './pl';
import type { LanguagePack } from './types';

export const LANGUAGES = [en, vi, pl] as const;

export type Lang = typeof LANGUAGES[number]['code'];

export const LANGS: Lang[] = LANGUAGES.map((l) => l.code);

const BY_CODE = new Map<string, LanguagePack>(
  LANGUAGES.map((l) => [l.code, l])
);

/** A language by code; English for an unknown code. */
export function pack(lang: string): LanguagePack {
  return BY_CODE.get(lang) ?? en;
}

export function isLang(v: unknown): v is Lang {
  return typeof v === 'string' && BY_CODE.has(v);
}

/** The language for a browser locale ("pl-PL" → pl), else English. */
export function langFor(browser: string | undefined | null): Lang {
  const code = (browser ?? '').toLowerCase().split('-')[0];
  return isLang(code) ? code : 'en';
}
