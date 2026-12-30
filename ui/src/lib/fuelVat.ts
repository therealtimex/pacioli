import { SHOWN } from './beforeItsBill';

type T = (key: string, params?: Record<string, string | number>) => string;

/**
 * Issue 462 (Product/UX): the sentence above the decision, which sales may
 * have fuel with the wrong VAT. Of a long list, the first few.
 */
export function fuelAbove(names: string[], t: T): string {
  const first = names.slice(0, SHOWN).join(', ');
  const more = names.length - SHOWN;
  return t('vatNotDeclared.above', {
    sales:
      more > 0 ? `${first} ${t('beforeItsBill.more', { count: more })}` : first,
  });
}
