/**
 * Task set1 (issue 129): Settings' Company group, as the core answers it
 * (GET /api/approvals/settings `company`, agent-tools/companyProfile.ts).
 * The core checks the tax code and stays the authority; its refusal codes
 * are worded here, in the session's words. taxCodeIssue mirrors its rule so
 * a bad value is caught at the field before Save (testCompanyGroupUi129
 * keeps the two in agreement).
 */
import type { SgIdentifiers } from './sgIdentifiers';
import type { WithdrawnCurrency } from './setup';

export interface CompanyAddress {
  name: string;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  country: string | null;
  lines: string[];
  formatted: string;
}

export interface CompanyLapses {
  address: number;
  taxCode: number;
  email: number;
  name: number;
}

export interface CompanyProfile {
  name: string | null;
  country: string | null;
  countryCode: string;
  currency: string | null;
  /** Issue 168 (task cur2): the currency is no longer in use, else null. */
  currencyWithdrawn?: WithdrawnCurrency | null;
  fiscalYear: { start: string; end: string } | null;
  chart: string | null;
  taxCode: {
    label: string | null;
    value: string | null;
    gstRegistrationNumber?: string | null;
    household?: boolean;
  } | null;
  contact: {
    email: string | null;
    phone: string | null;
    address: CompanyAddress | null;
  };
  lapses: CompanyLapses;
}

export interface CompanyChangeRequest {
  changed: boolean;
  actionId: string | null;
  lapsed: number;
  words: string;
}

export interface CompanyAddressInput {
  addressLine1: string;
  addressLine2?: string;
  city: string;
  state?: string;
  postalCode?: string;
  country: string;
}

/** The countries whose tax code has its own name, and its locale key. */
const TAX_LABELS = ['vn', 'us', 'sg', 'in', 'pl'];

/** The tax code row's label key: the country's name for it, else "Tax code". */
export function taxCodeLabelKey(countryCode: string): string {
  return TAX_LABELS.includes(countryCode)
    ? `company.tax.label.${countryCode}`
    : 'company.tax.label.default';
}

/** The format help under the field, by country (household: the 12 digits too). */
export function taxCodeHelpKey(
  countryCode: string,
  household = false
): string | null {
  if (countryCode === 'vn')
    return household ? 'company.tax.help.vnHousehold' : 'company.tax.help.vn';
  return ['us', 'in', 'pl'].includes(countryCode)
    ? `company.tax.help.${countryCode}`
    : null;
}

/** The core's refusal codes (agent-tools/companyProfile.ts TAX_CODE_REASON). */
const TAX_REFUSALS = [
  'TAX_CODE_VN_SHAPE',
  'TAX_CODE_VN_HOUSEHOLD_SHAPE',
  'TAX_CODE_EIN_SHAPE',
  'TAX_CODE_GSTIN_SHAPE',
  'TAX_CODE_NIP_SHAPE',
  'TAX_CODE_NIP_CHECK',
];

/**
 * A refusal of the tax code in the session's words, or null when the core
 * gave another reason (the page then says the core's words).
 */
export function taxRefusalKey(details: unknown): string | null {
  const reason = (details as { reason?: unknown } | null)?.reason;
  return typeof reason === 'string' && TAX_REFUSALS.includes(reason)
    ? `company.tax.refused.${reason}`
    : null;
}

/**
 * Task set1 (Product/UX S3-1): a typed tax code's format, checked before
 * Save so a wrong one is said at its field (the row can't stay open on a
 * refusal the server sends without its error box). The refusal key, or
 * null when it's fine or empty (empty clears).
 *
 * The same rules and reasons as the core's `checkTaxCode`
 * (agent-tools/companyProfile.ts), which stays the authority: anything it
 * still refuses is said in the row, and testCompanyGroupUi129 runs both
 * over one table. India's GSTIN is left to the core (its state codes and
 * check character live there).
 */
export function taxCodeIssue(
  countryCode: string,
  typed: string,
  household = false
): string | null {
  const v = typed.trim();
  if (!v) return null;
  const key = (reason: string) => `company.tax.refused.${reason}`;
  if (countryCode === 'vn') {
    const compact = v.replace(/\s+/g, '');
    const m = /^(\d{10})(?:-?(\d{3}))?$/.exec(compact);
    if (m && m[2] !== '000') return null;
    if (household && /^\d{12}$/.test(compact)) return null;
    return key(household ? 'TAX_CODE_VN_HOUSEHOLD_SHAPE' : 'TAX_CODE_VN_SHAPE');
  }
  if (countryCode === 'us')
    return /^\d{2}-?\d{7}$/.test(v) ? null : key('TAX_CODE_EIN_SHAPE');
  if (countryCode === 'pl') {
    const d = v.replace(/[\s-]/g, '');
    if (!/^\d{10}$/.test(d)) return key('TAX_CODE_NIP_SHAPE');
    const w = [6, 5, 7, 2, 3, 4, 5, 6, 7];
    const check = w.reduce((s, k, i) => s + k * Number(d[i]), 0) % 11;
    return check !== 10 && check === Number(d[9])
      ? null
      : key('TAX_CODE_NIP_CHECK');
  }
  return null;
}

/**
 * Task set1 (Product/UX S4-1): the company's country in the reader's
 * language ("Việt Nam", "Wietnam"), from its code; the stored name when
 * the code isn't a region the browser knows.
 */
export function countryWords(
  countryCode: string | null | undefined,
  stored: string | null | undefined,
  lang: string
): string | null {
  const code = (countryCode ?? '').toUpperCase();
  if (/^[A-Z]{2}$/.test(code)) {
    const name = new Intl.DisplayNames([lang], { type: 'region' }).of(code);
    if (name && name !== code) return name;
  }
  return stored ?? null;
}

/** A typed value as sent: empty clears (null). */
export const typedOrNull = (typed: string): string | null =>
  typed.trim() ? typed.trim() : null;

/** The approvals a save would lapse, for the row's line (0: no line). */
export type LapseKind = keyof CompanyLapses;

/** An address as typed: the three the core needs, or which is missing. */
export function addressIssue(a: {
  addressLine1: string;
  city: string;
  country: string;
}): 'addressLine1' | 'city' | 'country' | null {
  if (!a.addressLine1.trim()) return 'addressLine1';
  if (!a.city.trim()) return 'city';
  if (!a.country.trim()) return 'country';
  return null;
}

/** An address as sent: optional lines left empty are left out (cleared). */
export function addressInput(a: {
  addressLine1: string;
  addressLine2: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
}): CompanyAddressInput {
  const opt = (v: string) => (v.trim() ? v.trim() : undefined);
  return {
    addressLine1: a.addressLine1.trim(),
    ...(opt(a.addressLine2) ? { addressLine2: opt(a.addressLine2) } : {}),
    city: a.city.trim(),
    ...(opt(a.state) ? { state: opt(a.state) } : {}),
    ...(opt(a.postalCode) ? { postalCode: opt(a.postalCode) } : {}),
    country: a.country.trim(),
  };
}

/** Singapore's pair from the company's tax code, as the SG helpers read it. */
export function sgPairOf(
  company: CompanyProfile,
  sg: SgIdentifiers | null
): SgIdentifiers {
  return (
    sg ?? {
      uen: company.taxCode?.value ?? null,
      gstRegistrationNumber: company.taxCode?.gstRegistrationNumber ?? null,
      warnings: [],
    }
  );
}

/**
 * The Settings log's words for the Company group's records: the tax code
 * (`set_company_tax_code`, detail { label, before, after }) and the
 * contact (`set_company_contact`, detail { before, after } of email, phone,
 * address): only what changed, "{what}: {before} → {after}".
 */
export function companyLogWords(
  action: string,
  detail: unknown,
  t: (key: string, params?: Record<string, string>) => string
): string {
  const value = (v: unknown) =>
    typeof v === 'string' && v ? v : t('company.notSet');
  const d = (detail ?? {}) as {
    label?: string;
    before?: unknown;
    after?: unknown;
  };
  if (action === 'set_company_tax_code')
    return t('company.log.change', {
      what: d.label || t('company.tax.label.default'),
      before: value(d.before),
      after: value(d.after),
    });
  const b = (d.before ?? {}) as Record<string, unknown>;
  const a = (d.after ?? {}) as Record<string, unknown>;
  const parts = (['address', 'email', 'phone'] as const)
    .filter((k) => (b[k] ?? null) !== (a[k] ?? null))
    .map((k) =>
      t('company.log.change', {
        what: t(`company.${k}.label`),
        before: value(b[k]),
        after: value(a[k]),
      })
    );
  return parts.length ? parts.join('; ') : t('company.log.noChange');
}
