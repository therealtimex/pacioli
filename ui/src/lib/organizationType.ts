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

/** An option's text: the name, and for a type without a pack its issue. */
export function typeOptionText(o: OrganizationTypeOption, t: T): string {
  const name = typeWords(o.value, t, o.label);
  return o.available
    ? name
    : t('setup.orgTypeNotYet', { type: name, issue: String(o.issue ?? '') });
}
