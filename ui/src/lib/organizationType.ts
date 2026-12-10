/**
 * issue 107/98 (core r95): an organization type in the session's words. The
 * server's label is English; the page has its own words by the type's
 * value, and keeps the server's label for a type it doesn't know yet.
 */
import type { OrganizationTypeOption } from './setup';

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
 * ui r146 (issue 110-5): what a type brings, said under the field when it's
 * chosen (Circular 99/2025: its chart and statements, and the TT200
 * opening through an agent); '' for a type with nothing more to say.
 */
export function typeBrings(value: string | null | undefined, t: T): string {
  if (!value) return '';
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
