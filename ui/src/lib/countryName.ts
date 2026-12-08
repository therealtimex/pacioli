/**
 * ui r136 (Product/UX S4 2, #84): a country's name in the page's language,
 * for the time zone words ("Hoa Kỳ có nhiều múi giờ"). The server names a
 * company's country in English (countryInfo's name) and, outside setup,
 * sends no code; the browser has every country's name by its ISO code
 * (`Intl.DisplayNames`). English keeps the server's name.
 *
 * Only the countries the zone words name need a code: those whose
 * countryInfo lists several zones or none (a country with one gives its
 * zone and is never named). The list is countryInfo's, checked against
 * fixtures/countryInfo.json in ui/tests/testApprovalUi.spec.ts.
 * No Vue, no DOM.
 */
export const COUNTRY_CODES: Readonly<Record<string, string>> = {
  'American Samoa': 'as',
  Antarctica: 'aq',
  Argentina: 'ar',
  Australia: 'au',
  'Bolivia, Plurinational State of': 'bo',
  'Bonaire, Sint Eustatius and Saba': 'bq',
  'Bouvet Island': 'bv',
  Brazil: 'br',
  Canada: 'ca',
  Chile: 'cl',
  China: 'cn',
  Congo: 'cg',
  'Congo, The Democratic Republic of the': 'cd',
  Curaçao: 'cw',
  Ecuador: 'ec',
  'Falkland Islands (Malvinas)': 'fk',
  'French Polynesia': 'pf',
  'French Southern Territories': 'tf',
  Greenland: 'gl',
  Haiti: 'ht',
  'Heard Island and McDonald Islands': 'hm',
  'Holy See (Vatican City State)': 'va',
  Indonesia: 'id',
  'Ivory Coast': 'ci',
  Kazakhstan: 'kz',
  Kiribati: 'ki',
  'Korea, Democratic Peoples Republic of': 'kp',
  'Korea, Republic of': 'kr',
  'Lao Peoples Democratic Republic': 'la',
  Macao: 'mo',
  Macedonia: 'mk',
  Malaysia: 'my',
  'Marshall Islands': 'mh',
  Mexico: 'mx',
  'Micronesia, Federated States of': 'fm',
  'Moldova, Republic of': 'md',
  Mongolia: 'mn',
  'New Zealand': 'nz',
  'Palestinian Territory, Occupied': 'ps',
  Portugal: 'pt',
  'Russian Federation': 'ru',
  Réunion: 're',
  'Saint Barthélemy': 'bl',
  'Saint Helena, Ascension and Tristan da Cunha': 'sh',
  'Saint Martin (French part)': 'mf',
  'Saint Pierre and Miquelon': 'pm',
  'Sao Tome and Principe': 'st',
  'Sint Maarten (Dutch part)': 'sx',
  'South Georgia and the South Sandwich Islands': 'gs',
  Spain: 'es',
  'Svalbard and Jan Mayen': 'sj',
  Syria: 'sy',
  Taiwan: 'tw',
  Tanzania: 'tz',
  'Timor-Leste': 'tl',
  'Turks and Caicos Islands': 'tc',
  Ukraine: 'ua',
  'United States': 'us',
  'United States Minor Outlying Islands': 'um',
  Uzbekistan: 'uz',
  'Venezuela, Bolivarian Republic of': 've',
  'Virgin Islands, British': 'vg',
  'Virgin Islands, U.S.': 'vi',
  'Wallis and Futuna': 'wf',
  'Åland Islands': 'ax',
};

const names = new Map<string, Intl.DisplayNames | null>();
function regionNames(lang: string): Intl.DisplayNames | null {
  if (!names.has(lang)) {
    let d: Intl.DisplayNames | null = null;
    try {
      d = new Intl.DisplayNames([lang], { type: 'region', fallback: 'none' });
    } catch {
      d = null;
    }
    names.set(lang, d);
  }
  return names.get(lang) ?? null;
}

/**
 * `name` (the server's, in English) in `lang`: the browser's name for its
 * code (`code`, or the list's), else `name` as given.
 */
export function countryName(
  name: string,
  lang: string,
  code?: string | null
): string {
  if (!name || lang === 'en') return name;
  const c = code ?? COUNTRY_CODES[name];
  if (!c) return name;
  try {
    return regionNames(lang)?.of(c.toUpperCase()) || name;
  } catch {
    return name;
  }
}
