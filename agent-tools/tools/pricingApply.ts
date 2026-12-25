/**
 * #15, the draft side: pricing rules and coupons on sales drafts.
 *
 * The core applies rules itself when AccountingSettings.enablePricingRule is
 * on (Invoice.isPricingRuleApplied, InvoiceItem rate and discount formulas):
 * for each line it records the rule in `pricingRuleDetail`, and the rule
 * sets the line's rate ("rate"), its discount percent ("percentage") or its
 * discount amount, off each unit ("amount"; the core multiplies it by the
 * quantity, task rd2). Coupon-only rules apply
 * through the codes in `coupons`. Shape 3 of the posting content signs the
 * rule per line and the coupons (models/posting/postingContent.ts).
 *
 * The draft tools do not choose rules. They read what the core applied
 * (readPricing), check the stored draft carries exactly that effect, and say
 * so per line in `rates`. They refuse what they cannot vouch for: a discount
 * rule while discounts are off, product-discount (free item) rules, a rule
 * on a line in another unit, and a coupon the core dropped.
 *
 * The core does not re-apply a changed rule when a draft is saved again, and
 * it drops an unusable coupon but keeps the price it gave. So before posting,
 * pricingDrift checks each applied rule and coupon still holds as applied; a
 * draft whose pricing drifted is refused as stale, to be updated (the update
 * re-applies the rules) and approved again.
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { CouponCode } from 'models/baseModels/CouponCode/CouponCode';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { InvoiceItem } from 'models/baseModels/InvoiceItem/InvoiceItem';
import { PricingRule } from 'models/baseModels/PricingRule/PricingRule';
import {
  canApplyCouponCode,
  canApplyPricingRule,
  pricingRuleBasis,
  redeemableLoyaltyPoints,
} from 'models/helpers';
import { Money } from 'pesa';
import { FieldIssue } from '../errors';
import { dateToISO, moneyToString } from '../money';

export type RuleKind = 'rate' | 'percentage' | 'amount';

/** What a pricing rule did to one line. */
export interface RuleEffect {
  pricingRule: string;
  kind: RuleKind;
  /** The rate it set, the percentage it takes off, or the amount off the line. */
  value: string;
}

export interface PricingRead {
  effects: (RuleEffect | null)[];
  coupons: string[];
}

function effectOf(rule: Doc | Record<string, unknown>): RuleEffect | null {
  if (rule.discountType !== 'Price Discount') return null;
  const kind = rule.priceDiscountType as RuleKind;
  const value =
    kind === 'percentage'
      ? String(Number(rule.discountPercentage ?? 0))
      : moneyToString(
          kind === 'rate' ? rule.discountRate : rule.discountAmount
        );
  return { pricingRule: rule.name as string, kind, value };
}

/** The rule the core recorded for each line, and the coupons it kept. */
export async function readPricing(
  fyo: Fyo,
  doc: Doc,
  conversions: boolean[],
  requested: string[] = []
): Promise<{ read: PricingRead; issues: FieldIssue[] }> {
  const issues: FieldIssue[] = [];
  const details = (doc.pricingRuleDetail as Doc[]) ?? [];
  const byItem = new Map<string, string>();
  for (const d of details) {
    const item = d.referenceItem as string;
    if (item && !byItem.has(item)) byItem.set(item, d.referenceName as string);
  }
  const rows = (doc.items as Doc[]) ?? [];
  const effects: (RuleEffect | null)[] = [];
  const discounting = Boolean(
    fyo.singles.AccountingSettings?.enableDiscounting
  );
  const couponRules = await rulesOfCoupons(fyo, doc);
  const requestedRules = await codesByRule(fyo, requested);
  for (const [i, row] of rows.entries()) {
    // agent r222 (Product/UX on ui r175): each refusal's code and the facts
    // a page words it from; `message` stays the agent's.
    const facts = (rule: string | null, more: Record<string, string> = {}) => ({
      lineNumber: i + 1,
      item: row.item as string,
      rule,
      ...more,
    });
    if (row.isFreeItem) {
      issues.push({
        field: `items[${i}]`,
        message: `a product-discount rule added a free item, ${String(
          row.item
        )}; free-item rules aren't taken on invoices: disable the rule`,
        code: 'PRICING_RULE_FREE_ITEMS',
        params: facts(null),
      });
      effects.push(null);
      continue;
    }
    const name = byItem.get(row.item as string);
    if (!name) {
      effects.push(null);
      continue;
    }
    const rule = (await fyo.doc.getDoc('PricingRule', name)) as PricingRule;
    const effect = effectOf(rule);
    effects.push(effect);
    if (rule.isCouponCodeBased && !couponRules.has(name)) {
      issues.push({
        field: `items[${i}]`,
        message: couponOnlyLine(
          requestedRules.get(name),
          name,
          row.item as string
        ),
        ...(requestedRules.get(name)
          ? {
              code: 'PRICING_RULE_COUPON_NOT_KEPT',
              params: facts(name, { coupon: requestedRules.get(name)! }),
            }
          : { code: 'PRICING_RULE_COUPON_ONLY', params: facts(name) }),
      });
    } else if (!effect) {
      issues.push({
        field: `items[${i}]`,
        message: `pricing rule ${name} is a product discount (free items), which invoices don't take; disable the rule`,
        code: 'PRICING_RULE_FREE_ITEMS',
        params: facts(name),
      });
    } else if (effect.kind !== 'rate' && !discounting) {
      issues.push({
        field: `items[${i}]`,
        message: `pricing rule ${name} takes a ${effect.kind} discount, which takes effect only with discounts on: set enableDiscounting and a discountAccount with update_accounting_settings, or disable the rule`,
        code: 'PRICING_RULE_DISCOUNTS_OFF',
        params: facts(name, { kind: effect.kind }),
      });
    } else if (conversions[i]) {
      issues.push({
        field: `items[${i}].unit`,
        message: `pricing rule ${name} applies per stock unit; a line in another unit with a pricing rule is not supported yet. Give this line in the stock unit`,
        code: 'PRICING_RULE_OTHER_UNIT',
        params: facts(name, {
          unit: (row.transferUnit as string) || '',
          stockUnit: (row.unit as string) || '',
        }),
      });
    }
  }
  const coupons = ((doc.coupons as Doc[]) ?? [])
    .map((c) => c.coupons as string)
    .filter(Boolean);
  return { read: { effects, coupons }, issues };
}

/** The first requested code for each pricing rule (rule → code). */
export async function codesByRule(
  fyo: Fyo,
  codes: string[]
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!codes.length) return out;
  const rows = (await fyo.db.getAllRaw('CouponCode', {
    fields: ['name', 'pricingRule'],
    filters: { name: ['in', codes] },
  })) as { name: string; pricingRule?: string }[];
  for (const code of codes) {
    const rule = rows.find((r) => r.name === code)?.pricingRule;
    if (rule && !out.has(rule)) out.set(rule, code);
  }
  return out;
}

/** A coupon-only rule applied without its code: why, as best known. */
function couponOnlyLine(
  code: string | undefined,
  rule: string,
  item: string
): string {
  if (!code) return couponOnlyMessage(rule, item);
  return `pricing rule ${rule} on ${item} applies only with a coupon code; the core did not keep coupon ${code} (see the coupons refusal for why: its rule's items, its dates or amounts, or its use limit) but applied ${rule} anyway, so it is not taken`;
}

/**
 * verifier-2's suggestion (lead core2 follow-up item 4; narrowed in r48):
 * why a coupon was refused when the amount was the reason only because the
 * item has no rate of its own. The core judges a rule's amount limits on
 * pricingRuleBasis: the price list's rate (with the core's price list on),
 * else the item's own rate, else the line's rate, which a rate rule may have
 * replaced. So for an item the coupon's rule covers, with no rate of its own
 * and no core price list, the hint is given only when the amount as stated
 * meets the rule's limits and the amount at the replacing rate does not.
 */
export async function amountLimitOnLineRate(
  fyo: Fyo,
  doc: Doc,
  rule: string,
  lines: { item: string; quantity: number; rate?: string }[]
): Promise<string | null> {
  const row = (
    (await fyo.db.getAllRaw('PricingRule', {
      fields: [
        'minAmount',
        'maxAmount',
        'discountType',
        'priceDiscountType',
        'discountRate',
      ],
      filters: { name: rule },
    })) as Record<string, unknown>[]
  )[0];
  if (!row) return null;
  const min = fyo.pesa(String(row.minAmount ?? 0));
  const max = fyo.pesa(String(row.maxAmount ?? 0));
  if (min.isZero() && max.isZero()) return null;
  if (fyo.singles.AccountingSettings?.enablePriceList && doc.priceList) {
    return null;
  }
  const within = (amount: Money) =>
    (min.isZero() || amount.gte(min)) && (max.isZero() || amount.lte(max));
  const covered = new Set(
    (
      (await fyo.db.getAllRaw('PricingRuleItem', {
        fields: ['item'],
        filters: { parent: rule },
      })) as { item: string }[]
    ).map((r) => r.item)
  );
  const ruleRate =
    row.discountType === 'Price Discount' && row.priceDiscountType === 'rate'
      ? fyo.pesa(String(row.discountRate ?? 0))
      : null;
  const rows = ((doc.items as Doc[]) ?? []).filter((r) => !r.isFreeItem);
  for (const item of new Set(lines.map((l) => l.item))) {
    if (!covered.has(item)) continue;
    const own = (await fyo.getValue('Item', item, 'rate')) as Money | undefined;
    if (own && !own.isZero()) continue;
    const stated = lines
      .filter((l) => l.item === item && l.rate !== undefined)
      .reduce(
        (sum, l) => sum.add(fyo.pesa(String(l.rate)).mul(l.quantity)),
        fyo.pesa(0)
      );
    if (!within(stated)) continue;
    const quantity = rows
      .filter((r) => r.item === item)
      .reduce((sum, r) => sum + Number(r.quantity ?? 0), 0);
    // The rates the core may have judged on: the rule's own, and the
    // line's as the core left it (another rate rule).
    const rates = [
      ...(ruleRate && !ruleRate.isZero() ? [ruleRate] : []),
      ...rows
        .filter((r) => r.item === item && r.rate)
        .map((r) => r.rate as Money),
    ];
    const judged = rates
      .map((r) => r.mul(quantity))
      .find((amount) => !within(amount));
    if (!judged) continue;
    const limit =
      !min.isZero() && judged.lt(min)
        ? `under its minimum ${moneyToString(min)}`
        : `over its maximum ${moneyToString(max)}`;
    return (
      `item ${item} has no rate of its own, so the core judged the rule's amount limits on the line's rate after the rule ` +
      `(${moneyToString(judged)}, ${limit}), not on ${moneyToString(
        stated
      )} as stated. ` +
      `Give the item its own rate (update_item rate) if it has one, then draft again; otherwise tell the person why the code was refused`
    );
  }
  return null;
}

/** The pricing rules the draft's coupon codes name. */
async function rulesOfCoupons(fyo: Fyo, doc: Doc): Promise<Set<string>> {
  const codes = ((doc.coupons as Doc[]) ?? [])
    .map((c) => c.coupons as string)
    .filter(Boolean);
  if (!codes.length) return new Set();
  const rows = (await fyo.db.getAllRaw('CouponCode', {
    fields: ['pricingRule'],
    filters: { name: ['in', codes] },
  })) as { pricingRule?: string }[];
  return new Set(rows.map((r) => r.pricingRule).filter(Boolean) as string[]);
}

/*
 * A backstop: a coupon-only rule the core applied with none of its coupons
 * on the draft. Since core-dev-2's #15 fix a coupon-only rule is a
 * candidate only with one of its codes, so this should not happen; the
 * tools still never take a discount nobody gave a code for.
 */
const couponOnlyMessage = (rule: string, item: string) =>
  `pricing rule ${rule} on ${item} applies only with a coupon code, and none of its codes is on this draft; the core applied it anyway, so it is not taken. Give its coupon code in coupons, or disable the rule`;

/** The line's rate, discount percent and discount amount under `effect`. */
export function ruleExpectation(
  fyo: Fyo,
  effect: RuleEffect | null,
  statedRate: Money
): { rate: Money; percent: number; amount: Money } {
  const zero = fyo.pesa(0);
  if (!effect) return { rate: statedRate, percent: 0, amount: zero };
  if (effect.kind === 'rate') {
    return { rate: fyo.pesa(effect.value), percent: 0, amount: zero };
  }
  if (effect.kind === 'percentage') {
    return { rate: statedRate, percent: Number(effect.value), amount: zero };
  }
  return { rate: statedRate, percent: 0, amount: fyo.pesa(effect.value) };
}

export type ProgramTerms = {
  isEnabled?: boolean;
  disabledByUsage?: boolean;
  used?: number;
  maximumUse?: number;
};

/**
 * What a draft's pricing is checked against: the rules, coupons and programs
 * as they are now (`termsNow`), or as a till sale's record has them (issue
 * 325, till/salePriced.ts), so that both are judged by the same code.
 */
export interface PricingTerms {
  rule(name: string, item: string): Promise<PricingRule | null>;
  coupon(code: string): Promise<CouponCode | null>;
  program(name: string): Promise<ProgramTerms | null>;
  /** The item's quantity and amount before any rule (pricingRuleBasis). */
  basis(line: Doc): Promise<{ quantity: number; amount: Money }>;
  /** The points the customer can redeem on `date`. */
  balance(date: string): Promise<number>;
}

const termsNow = (fyo: Fyo, doc: Doc): PricingTerms => ({
  rule: async (name) =>
    (await fyo.db.exists('PricingRule', name))
      ? ((await fyo.doc.getDoc('PricingRule', name, {
          skipDocumentCache: true,
        })) as PricingRule)
      : null,
  coupon: async (code) =>
    (await fyo.db.exists('CouponCode', code))
      ? ((await fyo.doc.getDoc('CouponCode', code, {
          skipDocumentCache: true,
        })) as CouponCode)
      : null,
  program: async (name) =>
    (await fyo.db.exists('LoyaltyProgram', name))
      ? ((await fyo.db.get('LoyaltyProgram', name, [
          'isEnabled',
          'disabledByUsage',
          'used',
          'maximumUse',
        ])) as ProgramTerms)
      : null,
  basis: (line) =>
    pricingRuleBasis(
      doc as unknown as Invoice,
      line as unknown as InvoiceItem
    ),
  balance: (date) => redeemableLoyaltyPoints(fyo, doc.party as string, date),
});

/**
 * Why the pricing a draft carries no longer holds, or [] when it does: an
 * applied rule changed, was disabled or no longer applies to the line; a
 * coupon is gone, disabled, out of its dates or amounts, or used up.
 */
export async function pricingDriftFacts(
  fyo: Fyo,
  doc: Doc,
  requested: string[] = [],
  terms: PricingTerms = termsNow(fyo, doc)
): Promise<DriftLine[]> {
  const details = (doc.pricingRuleDetail as Doc[]) ?? [];
  const coupons = ((doc.coupons as Doc[]) ?? [])
    .map((c) => c.coupons as string)
    .filter(Boolean);
  if (!details.length && !coupons.length) return loyaltyDriftFacts(fyo, doc, terms);
  const drift: DriftLine[] = [];
  const rows = (doc.items as Doc[]) ?? [];
  const seen = new Set<string>();
  const hasCouponOf = async (rule: string) => {
    for (const code of coupons)
      if ((await terms.coupon(code))?.pricingRule === rule) return true;
    return false;
  };
  for (const d of details) {
    const item = d.referenceItem as string;
    const name = d.referenceName as string;
    if (!item || !name || seen.has(item)) continue;
    seen.add(item);
    // Issue 313: a rule is for every line of its item.
    const own = rows.filter((r) => r.item === item && !r.isFreeItem);
    if (!own.length) continue;
    const rule = await terms.rule(name, item);
    if (!rule) {
      drift.push(
        line(`pricing rule ${name} on ${item} no longer exists`, {
          kind: 'rule',
          rule: name,
          item,
          state: 'gone',
        })
      );
      continue;
    }
    if (!rule.isEnabled) {
      drift.push(
        line(`pricing rule ${name} on ${item} is disabled`, {
          kind: 'rule',
          rule: name,
          item,
          state: 'off',
        })
      );
      continue;
    }
    if (rule.isCouponCodeBased && !(await hasCouponOf(name))) {
      drift.push(
        line(
          couponOnlyLine(
            (await codesByRule(fyo, requested)).get(name),
            name,
            item
          ),
          { kind: 'rule', rule: name, item, state: 'couponOnly' }
        )
      );
      continue;
    }
    const effect = effectOf(rule);
    const carries = (row: Doc) =>
      effect?.kind === 'rate'
        ? (row.rate as Money).eq(fyo.pesa(effect.value))
        : effect?.kind === 'percentage'
        ? Number(row.itemDiscountPercent ?? 0) === Number(effect.value)
        : effect?.kind === 'amount'
        ? ((row.itemDiscountAmount as Money) ?? fyo.pesa(0)).eq(
            fyo.pesa(effect.value)
          )
        : false;
    if (!own.every(carries)) {
      drift.push(
        line(
          `pricing rule ${name} on ${item} is now ${
            effect ? `${effect.kind} ${effect.value}` : 'not a price discount'
          }, not what the draft carries`,
          { kind: 'rule', rule: name, item, state: 'changed' }
        )
      );
      continue;
    }
    // The core's basis (pricingRuleBasis): the item's quantity at its rate
    // before any rule, not the line's amount after this rule's own rate.
    const basis = await terms.basis(own[0]);
    if (
      !canApplyPricingRule(rule, doc.date as Date, basis.quantity, basis.amount)
    ) {
      drift.push(
        line(
          `pricing rule ${name} no longer applies to ${item} (dates, quantity or amount)`,
          { kind: 'rule', rule: name, item, state: 'notApplicable' }
        )
      );
    }
  }
  for (const code of coupons) {
    const coupon = await terms.coupon(code);
    if (!coupon) {
      drift.push(
        line(`coupon ${code} no longer exists`, {
          kind: 'coupon',
          code,
          state: 'gone',
        })
      );
      continue;
    }
    const maximumUse = Number(coupon.maximumUse ?? 0);
    if (!coupon.isEnabled)
      drift.push(
        line(`coupon ${code} is disabled`, {
          kind: 'coupon',
          code,
          state: 'off',
        })
      );
    else if (maximumUse > 0 && Number(coupon.used ?? 0) >= maximumUse)
      drift.push(
        line(`coupon ${code} is used up`, {
          kind: 'coupon',
          code,
          state: 'usedUp',
        })
      );
    else if (
      !canApplyCouponCode(coupon, doc.grandTotal as Money, doc.date as Date)
    )
      drift.push(
        line(`coupon ${code} no longer applies (dates or amounts)`, {
          kind: 'coupon',
          code,
          state: 'notApplicable',
        })
      );
  }
  return [...drift, ...(await loyaltyDriftFacts(fyo, doc, terms))];
}

/**
 * #16: why a draft's loyalty redemption no longer holds, or []: the
 * customer no longer has the points redeemable as at the invoice date
 * (another redemption posted since, or points expired), or the program was
 * disabled (by the owner, or by the core at its use limit: "used up").
 */
export async function loyaltyDriftFacts(
  fyo: Fyo,
  doc: Doc,
  terms: PricingTerms = termsNow(fyo, doc)
): Promise<DriftLine[]> {
  // Issue 201: a return gives points back, whatever the customer has now.
  if (!doc.redeemLoyaltyPoints || !doc.loyaltyProgram || doc.isReturn)
    return [];
  const drift: DriftLine[] = [];
  const program = doc.loyaltyProgram as string;
  const points = Number(doc.loyaltyPoints ?? 0);
  // Lead r9 add: the core's redeemable balance as at the invoice date, so
  // points that expired since the draft (or by its date) count as drift.
  const date = dateToISO(doc.date) ?? '';
  const balance = await terms.balance(date);
  if (points > balance) {
    drift.push(
      line(
        `the customer has ${balance} loyalty points redeemable on ${date} now, not the ${points} this draft redeems`,
        { kind: 'loyaltyPoints', balance, points, date }
      )
    );
  }
  const raw = await terms.program(program);
  if (!raw) {
    drift.push(
      line(`loyalty program ${program} no longer exists`, {
        kind: 'loyaltyProgram',
        program,
        state: 'gone',
      })
    );
    return drift;
  }
  // #86 (lead r102): a program the core switched off at its use limit says
  // so, with its count; one the owner switched off is "disabled".
  const used = Number(raw.used ?? 0);
  const maximumUse = Number(raw.maximumUse ?? 0);
  if (!raw.isEnabled && raw.disabledByUsage)
    drift.push(
      line(
        `loyalty program ${program} is used up (${used} of ${maximumUse} uses)`,
        {
          kind: 'loyaltyProgram',
          program,
          state: 'usedUp',
          used,
          limit: maximumUse,
        }
      )
    );
  else if (!raw.isEnabled)
    drift.push(
      line(`loyalty program ${program} is disabled`, {
        kind: 'loyaltyProgram',
        program,
        state: 'off',
      })
    );
  // A changed expense account is not drift: the core re-reads it on the
  // posting save and the approval signs it (loyaltyExpenseAccount, shape 3),
  // so the gate refuses an approval for the old one and posts to the new one
  // once approved again.
  return drift;
}

/**
 * #86 S3-5 (Product/UX r168): a drift line as facts, so a page words it in
 * its own language; `text` is the English agents and refusals read.
 */
export type DriftFact =
  | {
      kind: 'rule';
      rule: string;
      item: string;
      state: 'gone' | 'off' | 'couponOnly' | 'changed' | 'notApplicable';
    }
  | {
      kind: 'coupon';
      code: string;
      state: 'gone' | 'off' | 'usedUp' | 'notApplicable';
    }
  | { kind: 'loyaltyPoints'; balance: number; points: number; date: string }
  | {
      kind: 'loyaltyProgram';
      program: string;
      state: 'gone' | 'off' | 'usedUp';
      used?: number;
      limit?: number;
    };
export type DriftLine = { text: string; fact: DriftFact };
const line = (text: string, fact: DriftFact): DriftLine => ({ text, fact });

/** The drift in English (posting's refusal, agents' views). */
export async function pricingDrift(
  fyo: Fyo,
  doc: Doc,
  requested: string[] = []
): Promise<string[]> {
  return (await pricingDriftFacts(fyo, doc, requested)).map((d) => d.text);
}

/** #16: the loyalty part, in English. */
export async function loyaltyDrift(fyo: Fyo, doc: Doc): Promise<string[]> {
  return (await loyaltyDriftFacts(fyo, doc)).map((d) => d.text);
}
