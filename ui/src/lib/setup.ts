/**
 * #25: creating the company from the UI (core-dev's server side:
 * `GET /api/setup/company`, no credentials; `POST /api/setup/company` with
 * the approver token). What the setup page proposes and checks before it
 * sends; the server checks again and decides. No Vue, no DOM (tested in
 * ui/tests/testApprovalUi.spec.ts).
 */
import { countryName } from './countryName';

/**
 * #89 v2 (Product/UX S3 2): the US nonprofit chart, as the server lists it
 * (models/baseModels/SetupWizard getCOAList). A country that offers it
 * (the United States) gets a help line under the chart field, on the setup
 * page and on New company, since the chart can't be changed later.
 */
export const NONPROFIT_CHART = 'United States - Nonprofit (net assets)';

export function offersNonprofitChart(charts: string[] | undefined): boolean {
  return !!charts?.includes(NONPROFIT_CHART);
}

/**
 * issue 107/98 (core r95): one of a country's organization types, as
 * `GET /api/setup/company` lists it: with its chart, or `available: false`
 * and the issue that brings its pack.
 */
export interface OrganizationTypeOption {
  value: string;
  label: string;
  available: boolean;
  chartOfAccounts: string | null;
  issue: number | null;
  /**
   * issue 112: the chart is kept underneath, not the owner's to work in
   * (a household business): Setup says what the type brings, not the
   * chart's name.
   */
  hiddenChart?: boolean;
}

export interface SetupCountry {
  name: string;
  code: string;
  /** null for some countries: the person types it. */
  currency: string | null;
  /** "MM-DD", or null for the calendar year. */
  fiscalYearStart: string | null;
  dateFormat: string;
  /**
   * #84: the zone setup gives the company; null when the country has no
   * single one (the page asks; optional). Absent from an older server.
   */
  timeZone?: string | null;
  /** #84: the country's zones, when the server gives them (the field's list). */
  timeZones?: string[];
  charts: string[];
  defaultChart: string | null;
  /** issue 107/98: the country's types ([] for most); absent from an older server. */
  organizationTypes?: OrganizationTypeOption[];
  /** issue 107/98: the type of the country's default chart; null when none. */
  defaultOrganizationType?: string | null;
}

export interface SetupStatus {
  setupNeeded: boolean;
  mode?: 'page';
  /** Plugin mode: the approver token must be shown on /setup first. */
  claim?: { required: boolean; done: boolean };
  countries?: SetupCountry[];
}

export interface SetupForm {
  companyName: string;
  country: string;
  currency: string;
  fiscalYearStart: string;
  /** Editable too: either day fills the other (one year). */
  fiscalYearEnd: string;
  chartOfAccounts: string;
  /** #84: the zone picked for a country with no single one ('' for none). */
  timeZone: string;
  /**
   * issue 107/98: the organization type ('' or absent: none, for a country
   * with none).
   */
  organizationType?: string;
}

/** `POST /api/setup/claim`: the approver token, shown once (plugin mode). */
export interface ClaimedToken {
  token: string;
  shownAt: string;
}

export interface CreatedCompany {
  name: string;
  country: string;
  countryCode: string;
  currency: string;
  fiscalYearStart: string | null;
  fiscalYearEnd: string | null;
  chartOfAccounts: string | null;
  dateFormat: string | null;
}

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A real calendar date "YYYY-MM-DD" (2026-02-30 is not). */
export function isDate(s: string): boolean {
  const m = ISO.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return (
    d.getUTCFullYear() === +m[1] &&
    d.getUTCMonth() === +m[2] - 1 &&
    d.getUTCDate() === +m[3]
  );
}

/** The fiscal year's last day: one year after the start, less a day. */
export function fiscalYearEnd(start: string): string {
  const m = ISO.exec(start);
  if (!m || !isDate(start)) return '';
  const d = new Date(Date.UTC(+m[1] + 1, +m[2] - 1, +m[3]));
  // A start on 29 February: the next year has none, so the year is
  // 29 Feb … 28 Feb (Date rolls 29 Feb to 1 Mar; one day back is 28 Feb).
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/**
 * The fiscal year's first day from its last: the day after, a year earlier
 * (the server's rule, server/core.ts statedFiscalYear). '' when no one-year
 * fiscal year ends that day: 2028-02-28 (the year from 2027-03-01 ends
 * 2028-02-29).
 */
export function fiscalYearStartFrom(end: string): string {
  const m = ISO.exec(end);
  if (!m || !isDate(end)) return '';
  const next = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + 1));
  const start = new Date(
    Date.UTC(next.getUTCFullYear() - 1, next.getUTCMonth(), next.getUTCDate())
  )
    .toISOString()
    .slice(0, 10);
  return fiscalYearEnd(start) === end ? start : '';
}

/**
 * The fiscal year that contains `today`, for a country's start "MM-DD"
 * (the calendar year when it has none).
 */
export function fiscalYearFor(
  monthDay: string | null,
  today: string
): { start: string; end: string } {
  const year = Number(today.slice(0, 4));
  const md = monthDay && /^\d{2}-\d{2}$/.test(monthDay) ? monthDay : '01-01';
  let start = `${year}-${md}`;
  if (!isDate(start)) start = `${year}-02-28`; // 02-29 in a common year
  if (start > today) {
    start = `${year - 1}-${md}`;
    if (!isDate(start)) start = `${year - 1}-02-28`;
  }
  return { start, end: fiscalYearEnd(start) };
}

/** The form a country starts with (its currency, chart and fiscal year). */
export function formFor(
  country: SetupCountry,
  today: string,
  companyName = ''
): SetupForm {
  const fy = fiscalYearFor(country.fiscalYearStart, today);
  const form: SetupForm = {
    companyName,
    country: country.name,
    currency: country.currency ?? '',
    fiscalYearStart: fy.start,
    fiscalYearEnd: fy.end,
    chartOfAccounts: country.defaultChart ?? country.charts[0] ?? '',
    timeZone: '',
  };
  // issue 107/98: a country with types starts on its default one.
  const type = defaultTypeOf(country);
  return type ? withOrganizationType(form, country, type) : form;
}

/** issue 107/98: a country's types ([] for most, and from an older server). */
/**
 * ui r143 (Product/UX S4-1): the types that can be chosen first, each group
 * in the server's order (the United States listed three not yet available
 * above its two).
 */
export function availableFirst<T extends { available: boolean }>(
  types: readonly T[]
): T[] {
  return [
    ...types.filter((x) => x.available),
    ...types.filter((x) => !x.available),
  ];
}
export const typesOf = (country: SetupCountry | null | undefined) =>
  availableFirst(country?.organizationTypes ?? []);

/** The country's default type when it has a pack, else its first that has. */
function defaultTypeOf(country: SetupCountry): string {
  const types = typesOf(country).filter((x) => x.available);
  return (
    types.find((x) => x.value === country.defaultOrganizationType)?.value ??
    types[0]?.value ??
    ''
  );
}

/**
 * issue 107/98: a type chosen, and the chart it brings (the server takes a
 * chart given with a type only when it is the type's). '' leaves the chart.
 */
export function withOrganizationType<F extends SetupForm>(
  form: F,
  country: SetupCountry,
  value: string
): F {
  const type = typesOf(country).find((x) => x.value === value);
  return {
    ...form,
    organizationType: value,
    chartOfAccounts:
      type?.available && type.chartOfAccounts
        ? type.chartOfAccounts
        : form.chartOfAccounts,
  };
}

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/**
 * A date written in a company's date format, to show what the format means
 * ("MMM d, y" → "Apr 1, 2026"; "dd/MM/yyyy" → "01/04/2026"). The tokens the
 * countries use: y, yyyy, MMM, MM, M, dd, d (English month names, as the
 * books write them). '' for a date that is not one.
 */
export function dateExample(pattern: string, iso: string): string {
  const m = ISO.exec(iso);
  if (!m || !isDate(iso)) return '';
  const [y, mo, d] = [m[1], +m[2], +m[3]];
  const pad = (n: number) => String(n).padStart(2, '0');
  return pattern.replace(/yyyy|y|MMM|MM|M|dd|d/g, (tok) =>
    tok === 'yyyy' || tok === 'y'
      ? y
      : tok === 'MMM'
      ? MONTHS[mo - 1]
      : tok === 'MM'
      ? pad(mo)
      : tok === 'M'
      ? String(mo)
      : tok === 'dd'
      ? pad(d)
      : String(d)
  );
}

/** What the page refuses before sending, by field (i18n keys). */
export function setupIssues(
  form: SetupForm,
  countries: SetupCountry[]
): { field: keyof SetupForm; key: string }[] {
  const out: { field: keyof SetupForm; key: string }[] = [];
  if (!form.companyName.trim())
    out.push({ field: 'companyName', key: 'setup.issue.name' });
  const c = countries.find((x) => x.name === form.country);
  if (!c) out.push({ field: 'country', key: 'setup.issue.country' });
  if (!/^[A-Z]{3}$/.test(form.currency.trim()))
    out.push({ field: 'currency', key: 'setup.issue.currency' });
  if (!isDate(form.fiscalYearStart))
    out.push({ field: 'fiscalYearStart', key: 'setup.issue.start' });
  else if (form.fiscalYearEnd !== fiscalYearEnd(form.fiscalYearStart))
    out.push({ field: 'fiscalYearEnd', key: 'setup.issue.end' });
  if (c && c.charts.length && !c.charts.includes(form.chartOfAccounts))
    out.push({ field: 'chartOfAccounts', key: 'setup.issue.chart' });
  // issue 107/98: a country with types takes one that has a pack.
  const types = typesOf(c);
  const type = types.find((x) => x.value === form.organizationType);
  if (types.length && !type)
    out.push({ field: 'organizationType', key: 'setup.issue.typeRequired' });
  else if (type && !type.available)
    out.push({ field: 'organizationType', key: 'setup.issue.typeNoPack' });
  return out;
}

/** The body of `POST /api/setup/company`. */
export function setupBody(form: SetupForm) {
  return {
    companyName: form.companyName.trim(),
    country: form.country,
    currency: form.currency.trim(),
    fiscalYearStart: form.fiscalYearStart,
    fiscalYearEnd: form.fiscalYearEnd,
    ...(form.chartOfAccounts ? { chartOfAccounts: form.chartOfAccounts } : {}),
    // #84: only when picked; without one the server takes the country's.
    ...(form.timeZone.trim() ? { timeZone: form.timeZone.trim() } : {}),
    // issue 107/98: only for a country with types; it decides the chart.
    ...(form.organizationType
      ? { organizationType: form.organizationType }
      : {}),
  };
}

/**
 * A refusal's words. Through a web server, the tunnel and the page come last,
 * as technical help (Product/UX, 29 Dec): the usable action first.
 */
export function refusalWords(
  tr: (key: string, params?: Record<string, string>) => string,
  key: string,
  details: unknown
): string {
  const d = (details ?? {}) as Record<string, string>;
  const words = tr(key, d);
  return typeof d.tunnel === 'string' && typeof d.page === 'string'
    ? `${words} ${tr('companies.refused.tunnelHelp', d)}`
    : words;
}

/** The server's refusal in words (an i18n key), by its code. */
export const SETUP_REFUSALS: Record<string, string> = {
  approver_token_required: 'setup.refused.token',
  setup_not_for_agents: 'setup.refused.agent',
  setup_claim_pending: 'setup.refused.claim',
  already_shown: 'setup.claim.shown',
  setup_browser_only: 'setup.claim.browserOnly',
  setup_through_web_server: 'setup.claim.throughWebServer',
  key_release_used: 'companies.refused.releaseUsed',
  company_exists: 'setup.refused.exists',
  approver_not_configured: 'setup.refused.notConfigured',
  invalid_setup: 'setup.refused.invalid',
};

/** The server's field names, as the page's fields. */
export function setupField(field: string | undefined): keyof SetupForm | null {
  if (!field) return null;
  return (
    [
      'companyName',
      'country',
      'currency',
      'fiscalYearStart',
      'fiscalYearEnd',
      'chartOfAccounts',
      'timeZone',
      'organizationType',
    ] as const
  ).includes(field as keyof SetupForm)
    ? (field as keyof SetupForm)
    : null;
}

/**
 * issue 168 (task cur2): what the server sends beside a refused currency
 * that is no longer in use (server/setupCurrency.ts WithdrawnCurrency).
 */
export interface WithdrawnCurrency {
  code: string;
  country: string;
  /** Sweep 12-19 (cur2 FU 5): its ISO code, for its name in the page's language. */
  countryCode?: string;
  replacedBy: string;
  /** YYYY-MM */
  since: string;
  euro: boolean;
}

export function withdrawnOf(details: unknown): WithdrawnCurrency | null {
  const w = (details as { withdrawn?: unknown } | null)?.withdrawn as
    | Partial<WithdrawnCurrency>
    | undefined;
  if (
    !w ||
    typeof w.code !== 'string' ||
    typeof w.country !== 'string' ||
    typeof w.replacedBy !== 'string' ||
    typeof w.since !== 'string' ||
    !/^\d{4}-\d{2}$/.test(w.since)
  )
    return null;
  const { countryCode, ...rest } = w as WithdrawnCurrency;
  return {
    ...rest,
    ...(typeof countryCode === 'string' ? { countryCode } : {}),
    euro: w.euro === true,
  };
}

/** The country of a withdrawn code in the page's language (else as sent). */
export const withdrawnCountry = (w: WithdrawnCurrency, lang: string) =>
  countryName(w.country, lang, w.countryCode);

/**
 * The month a code was withdrawn, in the page's language: "December 2017",
 * "tháng 12/2017", "12.2017" (a Polish month name changes form after a
 * preposition, so the words put the number in brackets).
 */
export function withdrawnSince(since: string, lang: string): string {
  const [year, month] = since.split('-');
  if (lang === 'vi') return `tháng ${Number(month)}/${year}`;
  if (lang === 'pl') return `${month}.${year}`;
  return new Intl.DateTimeFormat('en', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(Date.UTC(Number(year), Number(month) - 1, 1));
}

/**
 * The words for a field the server refused: a withdrawn currency in the
 * page's language (issue 168, task cur2), else the server's own words
 * without the field's name in front ("currency: …").
 */
export function setupFieldRefusal(
  field: string,
  message: string,
  details: unknown,
  lang: string,
  t: (key: string, params?: Record<string, string>) => string
): string {
  const withdrawn = field === 'currency' ? withdrawnOf(details) : null;
  if (withdrawn) {
    // Every euro changeover was on 1 January: the year says it.
    if (withdrawn.euro)
      return t('setup.issue.currencyWithdrawnEuro', {
        code: withdrawn.code,
        country: withdrawnCountry(withdrawn, lang),
        year: withdrawn.since.slice(0, 4),
      });
    return t('setup.issue.currencyWithdrawn', {
      code: withdrawn.code,
      country: withdrawnCountry(withdrawn, lang),
      replacement: withdrawn.replacedBy,
      since: withdrawnSince(withdrawn.since, lang),
    });
  }
  // Sweep 12-19 (cur2 FU 2): the other two currency refusals in words.
  if (field === 'currency') {
    const d = (details ?? {}) as {
      unknown?: { code?: unknown };
      required?: { country?: unknown };
    };
    if (typeof d.unknown?.code === 'string')
      return t('setup.issue.currencyUnknown', { code: d.unknown.code });
    if (typeof d.required?.country === 'string')
      return t('setup.issue.currencyRequired', {
        country: d.required.country,
      });
  }
  return message.startsWith(`${field}: `)
    ? message.slice(field.length + 2)
    : message;
}
