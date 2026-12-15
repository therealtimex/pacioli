/**
 * issue 107/98 (core r95): an organization type in the session's words. The
 * server's label is English; the page has its own words by the type's
 * value, and keeps the server's label for a type it doesn't know yet.
 */
import type { OrganizationTypeOption } from './setup';
import type { CompanyView } from './views';

type T = (key: string, params?: Record<string, string | number>) => string;

/** The type's name: ours by value, else the server's label, else the value. */
export function typeWords(
  value: string | null | undefined,
  t: T,
  label?: string
): string {
  if (!value) return '';
  const key = `orgType.${value}`;
  const w = t(key);
  return w !== key ? w : label ?? value;
}

/**
 * ui r181 (issue 105; Product/UX 105-1 Q1): a type in a sentence: its
 * sentence name ("private foundation", "nonprofit") where it has one, else
 * its name as listed. The list's name keeps "(files Form 990-PF)".
 */
export function typeInSentence(
  value: string | null | undefined,
  t: T,
  label?: string
): string {
  if (!value) return '';
  const key = `orgType.inSentence.${value}`;
  const w = t(key);
  return w !== key ? w : typeWords(value, t, label);
}

/** issue 105: the US private foundation's type (models/organizationType). */
export const PRIVATE_FOUNDATION = 'private-foundation';

/**
 * ui r146 (issue 110-5): what a type brings, said under the field when it's
 * chosen (Circular 99/2025: its chart and statements, and the TT200
 * opening through an agent); '' for a type with nothing more to say.
 */
export function typeBrings(
  value: string | null | undefined,
  t: T,
  /**
   * tools r148 (Product/UX r147c S4): said on Settings, where the company
   * is already made: a type's own words for that, if it has any.
   */
  made = false
): string {
  if (!value) return '';
  if (made) {
    const k = `orgType.bringsMade.${value}`;
    const w = t(k);
    if (w !== k) return w;
  }
  const key = `orgType.brings.${value}`;
  const w = t(key);
  return w !== key ? w : '';
}

/**
 * An option's text: the name, and for a type without a pack "not available
 * yet" (ui r143, Product/UX S4-1: an owner doesn't know what issue 110 is;
 * the issues are said once, under the field: `typesLater`).
 */
export function typeOptionText(o: OrganizationTypeOption, t: T): string {
  const name = typeWords(o.value, t, o.label);
  return o.available ? name : t('setup.orgTypeNotYet', { type: name });
}

/** The types not available yet, each with its issue, in one line; or ''. */
export function typesLater(types: readonly OrganizationTypeOption[], t: T) {
  const later = types.filter((o) => !o.available);
  if (!later.length) return '';
  const list = later
    .map((o) => {
      const name = typeWords(o.value, t, o.label);
      return o.issue
        ? `${name} (${t('setup.issueRef', { issue: o.issue })})`
        : name;
    })
    .join('; ');
  return t('setup.orgTypesLater', { list });
}

/**
 * ui r143 (Product/UX S3-2): what a type change does to the chart, as far
 * as the page can tell: the type now brings its chart, so the chart stays
 * when both types' charts are the same, changes when they differ, and with
 * no type now (a chart of the company's own) becomes the new type's.
 */
export function chartChange(
  now: string | null,
  next: string,
  types: readonly OrganizationTypeOption[]
): { key: string; chart: string } | null {
  const to = types.find((x) => x.value === next)?.chartOfAccounts;
  if (!to) return null;
  const from = now ? types.find((x) => x.value === now)?.chartOfAccounts : null;
  return {
    key: !from
      ? 'settings.orgType.chartBecomes'
      : from === to
      ? 'settings.orgType.chartStays'
      : 'settings.orgType.chartChanges',
    chart: to,
  };
}

/**
 * Task 112b (the lead, 12-09): the types that keep TT133's chart hidden
 * underneath and their own circular's books (the server's `hiddenChart`,
 * models/organizationType; the page's tests pin the two lists equal): a
 * household business (Circular 152/2025), a micro-enterprise (Circular
 * 58/2026). Circular 133's DNN books and forms are not theirs.
 */
export const HIDDEN_CHART_TYPES: readonly string[] = [
  'micro',
  'household',
  // issue 139 (task hh5): an individual landlord keeps a lease register.
  'landlord',
];

/** The company's type when it keeps TT133's chart hidden, else null. */
export const hiddenChartType = (
  cv: CompanyView | null | undefined
): string | null => hiddenChartTypeOf(cv?.organizationType);

/**
 * ui r149 (112b follow-up 8): the same for a type by itself: the one in
 * force on a period's last day, as the lists answer it (asOf).
 */
export const hiddenChartTypeOf = (
  type: string | null | undefined
): string | null => (type && HIDDEN_CHART_TYPES.includes(type) ? type : null);

/**
 * ui r148a (Product/UX 112b S2): the server's refusal of a form for the
 * company's organization type (BUSINESS_RULE_VIOLATION, details.reason
 * FORM_NOT_FOR_ORGANIZATION_TYPE), which the CIT pages meet through
 * B02-DNN: the hidden-chart type it names ('household', 'micro'), 'another'
 * for another type, null for any other error. The page says it in its
 * own words, never the server's.
 */
export function formTypeRefusal(err: unknown): string | null {
  const e = err as {
    code?: unknown;
    details?: { reason?: unknown; organizationType?: unknown } | null;
  } | null;
  if (
    e?.code !== 'BUSINESS_RULE_VIOLATION' ||
    e.details?.reason !== 'FORM_NOT_FOR_ORGANIZATION_TYPE'
  )
    return null;
  const type = e.details.organizationType;
  return typeof type === 'string' && HIDDEN_CHART_TYPES.includes(type)
    ? type
    : 'another';
}
