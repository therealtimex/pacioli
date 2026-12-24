/**
 * #86 S3-5 (Product/UX r168): why posting would refuse a draft whose
 * pricing or loyalty redemption changed since the request, in the page's
 * language. The server sends each drift line in English (for agents) and
 * as facts (DriftFact); the page words the facts. A server without facts:
 * its English lines, as before.
 */
import { day, num } from './format';
import type { DriftFact } from './view';

type T = (key: string, params?: Record<string, string | number>) => string;

/** One fact in words (a clause, no full stop). */
export function driftClause(f: DriftFact, t: T): string {
  switch (f.kind) {
    case 'rule':
      return t(`drift.rule.${f.state}`, { rule: f.rule, item: f.item });
    case 'coupon':
      return t(`drift.coupon.${f.state}`, { code: f.code });
    case 'loyaltyPoints':
      return t('drift.loyaltyPoints', {
        balance: num(f.balance),
        points: num(f.points),
        date: day(f.date),
      });
    case 'loyaltyProgram':
      return f.state === 'usedUp' && f.limit
        ? t('drift.loyaltyProgram.usedUpOf', {
            program: f.program,
            used: num(f.used ?? 0),
            limit: num(f.limit),
          })
        : t(`drift.loyaltyProgram.${f.state}`, { program: f.program });
  }
}

/** The whole drift, joined; English lines when no facts came. */
export function driftWords(
  facts: DriftFact[] | undefined,
  english: string[] | undefined,
  t: T
): string {
  if (facts?.length) return facts.map((f) => driftClause(f, t)).join('; ');
  return (english ?? []).join('; ');
}

/**
 * S4-3: what was switched off (a loyalty program, a coupon or a pricing
 * rule), which switching back on would mend; [] when nothing was.
 */
export function switchedOff(facts: DriftFact[] | undefined): string[] {
  const names = (facts ?? []).flatMap((f) =>
    f.kind === 'loyaltyProgram' && f.state === 'off'
      ? [f.program]
      : f.kind === 'coupon' && f.state === 'off'
      ? [f.code]
      : f.kind === 'rule' && f.state === 'off'
      ? [f.rule]
      : []
  );
  return [...new Set(names)];
}

const ITEM_STATES: Record<string, string> = {
  missing: 'missing',
  cancelled: 'cancelled',
  submitted: 'submitted',
  changed: 'changed',
  'posts differently': 'postsDifferently',
  // Issue 263: a payment approved with its write-off through cash.
  'posts only the money that moved': 'moneyMoved',
  // Issue 287: a bill approved with VAT on 133 that can't be deducted.
  "posts VAT that can't be deducted in the cost": 'vatInCost',
  'posts its VAT to be deducted': 'vatDeducted',
  // Issue 302: a bill approved with all of a discount off 632.
  'takes its discount off where the goods went': 'discountMoved',
  // Issue 355: a bill for some prices, approved with its VAT left on 3389.
  'puts its VAT on the goods it is for': 'vatOnGoods',
  'pricing changed': 'pricingChanged',
  // core r125b (issue 118): a year-end close gone out of date.
  'close out of date': 'closeOutOfDate',
  // task g113 (issue 113): an income distribution gone out of date.
  'distribution out of date': 'distributionOutOfDate',
};

/** A batch item's not-current state (batches.ts itemState) in words; unknown: as given. */
export function itemStateText(status: string, t: T): string {
  const k = ITEM_STATES[status];
  return k ? t(`batch.itemState.${k}`) : status;
}
