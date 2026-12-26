/**
 * Issue 325: a till session posts at the prices its customers paid, though a
 * price rule, coupon or loyalty program changed since; and a rule changed
 * while the till was open is told to whoever approves the session. The server
 * sends the facts (agent-tools/till/salePriced.ts); these are the words.
 */
import { amt, num, when } from './format';
import type { Batch } from './view';
import type { Words } from './couponUses';

export type PricePaid = NonNullable<Batch['pricesPaid']>[number];
export type ChangedWhileOpen = NonNullable<Batch['changedWhileOpen']>[number];
type Discount = NonNullable<PricePaid['atSale']>;
type T = Words['t'];

/** A rule's discount: "10% off", "a price of 80,000". */
export function discountWords(
  { kind, value }: Discount,
  t: T,
  currency: string | null
): string {
  if (kind === 'freeItems') return t('tillPrices.discount.freeItems');
  return t(`tillPrices.discount.${kind}`, {
    value: kind === 'percentage' ? num(Number(value)) : amt(value, currency),
  });
}

/** What changed after the sales, in a sentence, and when if it's known. */
export function pricePaidWords(
  p: PricePaid,
  { t }: Words,
  currency: string | null
): string {
  const state = p.now.state;
  const what =
    p.kind === 'rule'
      ? t(`tillPrices.rule.${state}`, {
          rule: p.title,
          item: p.item ?? '',
          then: p.atSale ? discountWords(p.atSale, t, currency) : '',
          now: p.now.discount ? discountWords(p.now.discount, t, currency) : '',
        })
      : t(`tillPrices.${p.kind}.${state}`, { name: p.title });
  if (!p.changedAt) return what;
  return `${what} ${
    p.changedBy
      ? t('tillPrices.changedBy', { when: when(p.changedAt), who: p.changedBy })
      : t('tillPrices.changedAt', { when: when(p.changedAt) })
  }`;
}

/** An amount that names its currency: it's read beside a decision. */
function named(value: string, currency: string | null): string {
  const text = amt(value, currency);
  return currency ? `${text} ${currency}` : text;
}

/**
 * How much less the customers paid, before tax: more, below zero. Against the
 * rule before, or where that can't be told, against no rule at all.
 */
function lessWords(
  less: string,
  t: T,
  currency: string | null,
  against: '' | 'NoRule' = ''
): string {
  if (!Number(less)) return '';
  return less.startsWith('-')
    ? t(`tillPrices.open.more${against}`, {
        amount: named(less.slice(1), currency),
      })
    : t(`tillPrices.open.less${against}`, { amount: named(less, currency) });
}

/** A rule made or changed after the till opened, before these sales. */
export function changedWhileOpenWords(
  c: ChangedWhileOpen,
  { t }: Words,
  currency: string | null
): string {
  const key = c.isNew ? 'made' : c.before ? 'changed' : 'changedOnly';
  return [
    t(`tillPrices.open.${key}`, {
      rule: c.title,
      item: c.item,
      when: when(c.changedAt),
      then: c.before ? discountWords(c.before, t, currency) : '',
      now: discountWords(c.atSale, t, currency),
    }),
    c.changedBy ? t('tillPrices.open.by', { who: c.changedBy }) : '',
    c.lessPaid !== null
      ? lessWords(c.lessPaid, t, currency)
      : lessWords(c.lessThanWithoutRule ?? '0', t, currency, 'NoRule'),
  ]
    .filter(Boolean)
    .join(' ');
}

const salesOf = (rows: { sales: string[] }[]) =>
  new Set(rows.flatMap((r) => r.sales)).size;

/** Directly above the decision: how many sales post at the price paid. */
export const pricesPaidAbove = (rows: PricePaid[], { tn }: Words) =>
  tn('tillPrices.above', salesOf(rows));

/**
 * The same for rules changed while the till was open, with what the customers
 * paid less for it, where that is known of each: than with the rules before,
 * or else than without a rule. The two are never added up.
 */
export function changedWhileOpenAbove(
  rows: ChangedWhileOpen[],
  { t, tn }: Words,
  currency: string | null
): string {
  const sumOf = (of: (r: ChangedWhileOpen) => string | null | undefined) =>
    rows.every((r) => typeof of(r) === 'string')
      ? rows.reduce((sum, r) => sum + Number(of(r)), 0).toFixed(2)
      : null;
  const less = sumOf((r) => r.lessPaid);
  const without = sumOf((r) => r.lessThanWithoutRule);
  return [
    tn('tillPrices.open.above', salesOf(rows)),
    less !== null
      ? lessWords(less, t, currency)
      : lessWords(without ?? '0', t, currency, 'NoRule'),
  ]
    .filter(Boolean)
    .join(' ');
}

/** Why the prices of a till's sales couldn't be taken as paid; [] for none. */
export function noProofWords(b: Pick<Batch, 'notCurrent'>, t: T): string[] {
  return (['saleChanged', 'noRecord'] as const).flatMap((why) => {
    const names = (b.notCurrent ?? [])
      .filter((n) => n.noProof === why)
      .map((n) => n.name);
    if (!names.length) return [];
    return [
      t(`tillPrices.${why}`, {
        names: `${names.slice(0, 5).join(', ')}${
          names.length > 5 ? ', …' : ''
        }`,
      }),
    ];
  });
}
