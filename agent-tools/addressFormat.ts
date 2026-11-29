/**
 * Printable addresses (#10, for #6): an address's lines in its country's
 * postal order, and one formatted string of them.
 *
 * The orders follow the common postal conventions (as collected in Google's
 * libaddressinput formats) for the countries Pacioli ships charts for and
 * other frequent ones. Any other country gets a generic order: street lines,
 * city, then state and postal code. The country's name is always the last
 * line, so an address prints the same wherever the reader is.
 *
 * Template tokens: %A street lines (always a line of its own), %C city,
 * %S state, %Z postal code, %n a new line. Between two tokens, spaces,
 * commas and hyphens are a separator, dropped with an empty token; other
 * text before a token (〒) belongs to it.
 */
import { getCountryCodeFromCountry } from 'utils/misc';

export interface AddressParts {
  addressLine1?: string | null;
  addressLine2?: string | null;
  city?: string | null;
  state?: string | null;
  postalCode?: string | null;
  country?: string | null;
}

export interface FormattedAddress {
  /** The lines as printed, street first (or as the country orders them). */
  lines: string[];
  /** The lines joined with ", ": one string per address. */
  formatted: string;
  /**
   * The order used: the country's ISO code (`us`), `jp-local`, `cn-local` or
   * `kr-local` for an address in Japanese, Chinese or Korean script, or
   * `default`.
   */
  format: string;
}

const STREET_LAST_ZIP_CITY = '%A%n%Z %C';

/** By ISO 3166 alpha-2 code, lowercase (fixtures/countryInfo.json). */
const FORMATS: Record<string, string> = {
  us: '%A%n%C, %S %Z',
  ca: '%A%n%C %S %Z',
  au: '%A%n%C %S %Z',
  nz: '%A%n%C %Z',
  gb: '%A%n%C%n%Z',
  ie: '%A%n%C%n%S%n%Z',
  in: '%A%n%C %Z%n%S',
  jp: '%A%n%C, %S%n%Z',
  vn: '%A%n%C%n%S %Z',
  cn: '%A%n%C%n%S, %Z',
  kr: '%A%n%C%n%S%n%Z',
  sg: '%A%n%C %Z',
  my: '%A%n%Z %C%n%S',
  id: '%A%n%C%n%S %Z',
  th: '%A%n%C%n%S %Z',
  ph: '%A%n%C%n%Z %S',
  ae: '%A%n%C%n%S',
  za: '%A%n%C%n%Z',
  br: '%A%n%C-%S%n%Z',
  mx: '%A%n%Z %C, %S',
  es: '%A%n%Z %C %S',
  it: '%A%n%Z %C %S',
  de: STREET_LAST_ZIP_CITY,
  fr: STREET_LAST_ZIP_CITY,
  nl: STREET_LAST_ZIP_CITY,
  be: STREET_LAST_ZIP_CITY,
  ch: STREET_LAST_ZIP_CITY,
  at: STREET_LAST_ZIP_CITY,
  pt: STREET_LAST_ZIP_CITY,
  se: STREET_LAST_ZIP_CITY,
  no: STREET_LAST_ZIP_CITY,
  dk: STREET_LAST_ZIP_CITY,
  fi: STREET_LAST_ZIP_CITY,
  pl: STREET_LAST_ZIP_CITY,
};

/**
 * Written in the country's own script, Japan, China and Korea put the
 * largest unit first: prefecture (province) and city run together in Japan
 * and China; Korea separates province and city with a space and puts the
 * postal code last (libaddressinput's `%S %C%D%n%A%n%Z`, without a district).
 */
const LOCAL_FORMATS: Record<string, string> = {
  jp: '〒%Z%n%S%C%n%A',
  cn: '%Z%n%S%C%n%A',
  kr: '%S %C%n%A%n%Z',
};
/** Kana, CJK ideographs, and Hangul (syllables and jamo). */
const LOCAL_SCRIPT = /[぀-ヿ㐀-䶿一-鿿가-힯ᄀ-ᇿ㄰-㆏]/;

const DEFAULT_FORMAT = '%A%n%C%n%S %Z';

type Token = 'C' | 'S' | 'Z';

function renderLine(template: string, values: Record<Token, string>): string {
  // Split into (text before, token) pairs; the text after the last token is
  // kept only when the line has a token value.
  const parts: { before: string; token: Token }[] = [];
  const re = /%([CSZ])/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(template))) {
    parts.push({ before: template.slice(last, m.index), token: m[1] as Token });
    last = re.lastIndex;
  }
  let out = '';
  for (const { before, token } of parts) {
    const value = values[token];
    if (!value) continue;
    const isSeparator = /^[\s,-]*$/.test(before);
    if (isSeparator) {
      out += out ? before : '';
    } else {
      // A prefix such as 〒 stays with its token; separators around it go
      // when nothing precedes.
      out += out ? before : before.replace(/^[\s,-]+/, '');
    }
    out += value;
  }
  return out.trim();
}

const clean = (v: string | null | undefined) =>
  typeof v === 'string' ? v.trim() : '';

export function formatAddress(a: AddressParts): FormattedAddress {
  const values = {
    A: [clean(a.addressLine1), clean(a.addressLine2)].filter(Boolean),
    C: clean(a.city),
    S: clean(a.state),
    Z: clean(a.postalCode),
  };
  const country = clean(a.country);
  const code = country ? getCountryCodeFromCountry(country).toLowerCase() : '';
  const local =
    LOCAL_FORMATS[code] &&
    [...values.A, values.C, values.S].some((v) => LOCAL_SCRIPT.test(v));
  const template = local
    ? LOCAL_FORMATS[code]
    : FORMATS[code] ?? DEFAULT_FORMAT;

  const lines: string[] = [];
  for (const line of template.split('%n')) {
    if (line === '%A') {
      lines.push(...values.A);
      continue;
    }
    const rendered = renderLine(line, values);
    if (rendered) lines.push(rendered);
  }
  if (country) lines.push(country);
  return {
    lines,
    formatted: lines.join(', '),
    format: local ? `${code}-local` : FORMATS[code] ? code : 'default',
  };
}
