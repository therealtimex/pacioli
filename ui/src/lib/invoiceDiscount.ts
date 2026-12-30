/**
 * Issue 253: a discount on the whole invoice, before tax, on the owner's New
 * invoice page: its form, the checks before saving, what it takes off, and
 * what is sent. The core works out what posts; this is the same sum
 * (percentOfLines), so the page agrees with the request that comes after it.
 * No Vue, no DOM.
 */
import type { FormIssue } from './draftForm';
import { toUnits, unitsToString } from './money';
import { typedIssue, typedPercent, typedValue } from './typedNumber';

export interface DiscountForm {
  value: string;
  as: 'percent' | 'amount';
}
/** One unit of `toUnits`. */
const ONE = toUnits('1') ?? 1n;

const valueOf = (d: DiscountForm, decimals: number) =>
  d.as === 'percent' ? typedPercent(d.value) : typedValue(d.value, decimals);

/** What the lines come to with it: null while it can't be told. */
export function discounted(
  d: DiscountForm,
  lines: string,
  decimals: number
): { off: string; left: string } | null {
  const [total, value] = [toUnits(lines), toUnits(valueOf(d, decimals))];
  if (total === null || !value || value < 0n) return null;
  let off = value;
  if (d.as === 'percent') {
    // To the currency's own decimals, half up, as the core rounds it.
    const step = ONE / 10n ** BigInt(decimals);
    const by = ONE * 100n * step;
    off = ((total * value + by / 2n) / by) * step;
  }
  if (off >= total) return null;
  return { off: unitsToString(off), left: unitsToString(total - off) };
}

/** What is wrong with it, at its field; nothing: it may be sent. */
export function discountIssue(
  d: DiscountForm | null | undefined,
  lines: string,
  decimals: number
): FormIssue[] {
  if (!d) return [];
  const say = (key: string, params?: FormIssue['params']) => [
    { field: 'discount', key: `draft.discount.issue.${key}`, params },
  ];
  if (!d.value.trim()) return say('empty');
  const v = valueOf(d, decimals);
  const fraction = v.split('.')[1] ?? '';
  const places = fraction.replace(/0+$/, '').length;
  if (d.as === 'percent') {
    const units = toUnits(v);
    const isPercent = !!units && units < 100n * ONE && places <= 4;
    return isPercent ? [] : say('percent');
  }
  const issue = typedIssue(d.value, decimals);
  if (issue && issue.key !== 'draft.issue.amountFormat')
    return [{ field: 'discount', ...issue }];
  if (!toUnits(v)) return say('amount');
  // Without a line there is nothing to compare: the lines say so themselves.
  const total = toUnits(lines) ?? 0n;
  if (total > 0n && (toUnits(v) ?? 0n) >= total)
    return say('tooLarge', { amount: lines });
  return [];
}

export const discountBody = (
  d: DiscountForm | null | undefined,
  decimals: number
) =>
  !d
    ? {}
    : d.as === 'percent'
    ? { discountPercent: valueOf(d, decimals) }
    : { discountAmount: valueOf(d, decimals) };

/** The server's refusals of it, in the owner's words, at the one field. */
const WORDS: Record<string, string> = {
  DISCOUNTING_OFF: 'draft.discount.switchedOff',
  DISCOUNT_ACCOUNT_MISSING: 'draft.discount.noAccount',
  DISCOUNT_CONTRACTOR_BILL: 'draft.discount.contractor',
  DISCOUNT_SALES_ONLY: 'draft.discount.salesOnly',
  DISCOUNT_NEEDS_RECEIPT: 'draft.discount.needsReceipt',
};
export function withDiscountWords(
  issues: FormIssue[],
  party: string
): FormIssue[] {
  return issues.map((i) => {
    if (!/^discount(Amount|Percent)$/.test(i.field)) return i;
    const key = i.code ? WORDS[i.code] : undefined;
    const basis = i.facts?.basis;
    return {
      ...i,
      field: 'discount',
      ...(key
        ? { key, params: { party: party.trim() } }
        : i.code === 'DISCOUNT_TOO_LARGE' && typeof basis === 'string'
        ? { key: 'draft.discount.issue.tooLarge', params: { amount: basis } }
        : {}),
    };
  });
}
