/**
 * #15, the draft side: pricing rules and coupons on sales drafts.
 *
 * The core applies rules itself when AccountingSettings.enablePricingRule is
 * on (Invoice.isPricingRuleApplied, InvoiceItem rate and discount formulas):
 * for each line it records the rule in `pricingRuleDetail`, and the rule
 * sets the line's rate ("rate"), its discount percent ("percentage") or its
 * discount amount, off the whole line ("amount"). Coupon-only rules apply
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
    if (row.isFreeItem) {
      issues.push({
        field: `items[${i}]`,
        message:
          'a product-discount rule added a free item; free-item rules are not supported until stock exists (v0.4)',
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
        message: await couponOnlyLine(
          fyo,
          requestedRules.get(name),
          name,
          row.item as string
        ),
      });
    } else if (!effect) {
      issues.push({
        field: `items[${i}]`,
        message: `pricing rule ${name} is a product discount (free items), not supported until stock exists (v0.4)`,
      });
    } else if (effect.kind !== 'rate' && !discounting) {
      issues.push({
        field: `items[${i}]`,
        message: `pricing rule ${name} takes a ${effect.kind} discount, which takes effect only with discounts on: set enableDiscounting and a discountAccount with update_accounting_settings, or disable the rule`,
      });
    } else if (conversions[i]) {
      issues.push({
        field: `items[${i}].unit`,
        message: `pricing rule ${name} applies per stock unit; a line in another unit with a pricing rule is not supported yet. Give this line in the stock unit`,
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

/**
 * The item among `items` where `rule` is listed but is NOT the first rule
 * the core lists for it, or null. The core keeps a coupon only if its rule
 * is the first PricingRuleItem row for the item and unit
 * (getPricingRulesOfCoupons, pricingRuleDocNames[0]; inherited from Frappe
 * Books, reported to core-dev-2), so only then can the defect be why a code
 * was dropped (verifier-2 r42). The same query as the core's, in its order:
 * fyo.db.getAll on PricingRuleItem by item and the item's stock unit.
 */
export async function itemWhereRuleNotListedFirst(
  fyo: Fyo,
  rule: string,
  items: string[]
): Promise<string | null> {
  for (const item of items) {
    const unit = (await fyo.getValue('Item', item, 'unit')) as string;
    const parents = (
      (await fyo.db.getAll('PricingRuleItem', {
        fields: ['parent'],
        filters: { item, unit },
      })) as { parent: string }[]
    ).map((r) => r.parent);
    if (parents.includes(rule) && parents[0] !== rule) return item;
  }
  return null;
}

/** A coupon-only rule applied without its code: why, as best known. */
async function couponOnlyLine(
  fyo: Fyo,
  code: string | undefined,
  rule: string,
  item: string
): Promise<string> {
  if (!code) return couponOnlyMessage(rule, item);
  if (await itemWhereRuleNotListedFirst(fyo, rule, [item])) {
    return droppedCouponOnLine(code, rule, item);
  }
  return `pricing rule ${rule} on ${item} applies only with a coupon code; the core did not keep coupon ${code} (see the coupons refusal for why: its rule's items, its dates or amounts, or its use limit) but applied ${rule} anyway, so it is not taken`;
}

/*
 * verifier-2 r40 note 1: the agent sent the rule's code, the core dropped it
 * (the first-listed-rule defect) and applied the rule anyway.
 */
const droppedCouponOnLine = (code: string, rule: string, item: string) =>
  `the core did not take coupon ${code} for ${item}: its rule ${rule} shares the item with another pricing rule, and the core matches a coupon only against the first rule listed for an item (a known core defect, reported). It applied ${rule} anyway, so it is not taken. Until the core is fixed, give the coupon rule an item of its own`;

export const droppedCouponMessage = (
  code: string,
  rule: string,
  item: string
) =>
  `the core did not take coupon ${code}: its rule ${rule} shares ${item} with another pricing rule, and the core matches a coupon only against the first rule listed for an item (a known core defect, reported). Until the core is fixed, give the coupon rule an item of its own`;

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
 * A coupon-only rule the core applied with none of its coupons on the draft.
 * The core does this when another rule covers the item with a higher
 * priority but fails its conditions (Invoice.getPricingRule checks coupons
 * only when the top rule is coupon-based; inherited from Frappe Books,
 * reported to core-dev-2). The tools do not take a discount nobody gave a
 * code for.
 */
const couponOnlyMessage = (rule: string, item: string) =>
  `pricing rule ${rule} on ${item} applies only with a coupon code, and none of its codes is on this draft; the core applied it anyway (a known core defect when another rule covers the item), so it is not taken. Until the core is fixed, give the coupon rule an item of its own, or disable it`;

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

/**
 * Why the pricing a draft carries no longer holds, or [] when it does: an
 * applied rule changed, was disabled or no longer applies to the line; a
 * coupon is gone, disabled, out of its dates or amounts, or used up.
 */
export async function pricingDrift(
  fyo: Fyo,
  doc: Doc,
  requested: string[] = []
): Promise<string[]> {
  const details = (doc.pricingRuleDetail as Doc[]) ?? [];
  const coupons = ((doc.coupons as Doc[]) ?? [])
    .map((c) => c.coupons as string)
    .filter(Boolean);
  if (!details.length && !coupons.length) return loyaltyDrift(fyo, doc);
  const drift: string[] = [];
  const rows = (doc.items as Doc[]) ?? [];
  const seen = new Set<string>();
  for (const d of details) {
    const item = d.referenceItem as string;
    const name = d.referenceName as string;
    if (!item || !name || seen.has(item)) continue;
    seen.add(item);
    const row = rows.find((r) => r.item === item);
    if (!row) continue;
    if (!(await fyo.db.exists('PricingRule', name))) {
      drift.push(`pricing rule ${name} on ${item} no longer exists`);
      continue;
    }
    const rule = (await fyo.doc.getDoc('PricingRule', name, {
      skipDocumentCache: true,
    })) as PricingRule;
    if (!rule.isEnabled) {
      drift.push(`pricing rule ${name} on ${item} is disabled`);
      continue;
    }
    if (rule.isCouponCodeBased && !(await rulesOfCoupons(fyo, doc)).has(name)) {
      drift.push(
        await couponOnlyLine(
          fyo,
          (await codesByRule(fyo, requested)).get(name),
          name,
          item
        )
      );
      continue;
    }
    const effect = effectOf(rule);
    const now =
      effect?.kind === 'rate'
        ? (row.rate as Money).eq(fyo.pesa(effect.value))
        : effect?.kind === 'percentage'
        ? Number(row.itemDiscountPercent ?? 0) === Number(effect.value)
        : effect?.kind === 'amount'
        ? ((row.itemDiscountAmount as Money) ?? fyo.pesa(0)).eq(
            fyo.pesa(effect.value)
          )
        : false;
    if (!now) {
      drift.push(
        `pricing rule ${name} on ${item} is now ${
          effect ? `${effect.kind} ${effect.value}` : 'not a price discount'
        }, not what the draft carries`
      );
      continue;
    }
    // The core's basis (pricingRuleBasis): the item's quantity at its rate
    // before any rule, not the line's amount after this rule's own rate.
    const basis = await pricingRuleBasis(
      doc as unknown as Invoice,
      row as unknown as InvoiceItem
    );
    if (
      !canApplyPricingRule(rule, doc.date as Date, basis.quantity, basis.amount)
    ) {
      drift.push(
        `pricing rule ${name} no longer applies to ${item} (dates, quantity or amount)`
      );
    }
  }
  for (const code of coupons) {
    if (!(await fyo.db.exists('CouponCode', code))) {
      drift.push(`coupon ${code} no longer exists`);
      continue;
    }
    const coupon = (await fyo.doc.getDoc('CouponCode', code, {
      skipDocumentCache: true,
    })) as CouponCode;
    const maximumUse = Number(coupon.maximumUse ?? 0);
    if (!coupon.isEnabled) drift.push(`coupon ${code} is disabled`);
    else if (maximumUse > 0 && Number(coupon.used ?? 0) >= maximumUse)
      drift.push(`coupon ${code} is used up`);
    else if (
      !canApplyCouponCode(coupon, doc.grandTotal as Money, doc.date as Date)
    )
      drift.push(`coupon ${code} no longer applies (dates or amounts)`);
  }
  return [...drift, ...(await loyaltyDrift(fyo, doc))];
}

/**
 * #16: why a draft's loyalty redemption no longer holds, or []: the
 * customer no longer has the points redeemable as at the invoice date
 * (another redemption posted since, or points expired), or the program was
 * disabled.
 */
export async function loyaltyDrift(fyo: Fyo, doc: Doc): Promise<string[]> {
  if (!doc.redeemLoyaltyPoints || !doc.loyaltyProgram) return [];
  const drift: string[] = [];
  const program = doc.loyaltyProgram as string;
  const points = Number(doc.loyaltyPoints ?? 0);
  // Lead r9 add: the core's redeemable balance as at the invoice date, so
  // points that expired since the draft (or by its date) count as drift.
  const date = dateToISO(doc.date) ?? '';
  const balance = await redeemableLoyaltyPoints(fyo, doc.party as string, date);
  if (points > balance) {
    drift.push(
      `the customer has ${balance} loyalty points redeemable on ${date} now, not the ${points} this draft redeems`
    );
  }
  if (!(await fyo.db.exists('LoyaltyProgram', program))) {
    drift.push(`loyalty program ${program} no longer exists`);
    return drift;
  }
  const raw = (await fyo.db.get('LoyaltyProgram', program, ['isEnabled'])) as {
    isEnabled?: boolean;
  };
  if (!raw.isEnabled) drift.push(`loyalty program ${program} is disabled`);
  // A changed expense account is not drift: the core re-reads it on the
  // posting save and the approval signs it (loyaltyExpenseAccount, shape 3),
  // so the gate refuses an approval for the old one and posts to the new one
  // once approved again.
  return drift;
}
