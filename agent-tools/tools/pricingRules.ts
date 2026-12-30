/**
 * Pricing rules and coupon codes (#15, v0.3): managing them.
 *
 * A pricing rule lowers the price of named items on sales documents: a
 * fixed rate, a percentage off, or an amount off per unit (Frappe Books'
 * "Price Discount"). It can be limited by quantity, amount, dates and
 * priority, and can apply only with a coupon code. A coupon code names one
 * such rule, with its own dates, amounts and a use limit.
 *
 * Both are master data: changing them posts nothing and needs no approval;
 * each change is an agent write with its reason.
 *
 * Not offered (lead's decision): "Product Discount" rules, which add free
 * items; invoices don't take them (a draft given one is refused on the line,
 * PRICING_RULE_FREE_ITEMS, agent r222).
 *
 * Sales drafts apply the rules (tools/pricingApply.ts, the draft side): the
 * core picks the rule per line, and content shape 3 signs it.
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { isPesa } from 'fyo/utils';
import { FieldIssue, validationError } from '../errors';
import { conflict, loadDoc, loadRaw } from '../helpers';
import { dateFromISO, dateToISO, moneyToString } from '../money';
import { InferShape, s, writeFields } from '../spec';
import { tillSalesNote } from '../till/salesWithoutRecord';
import { ReadTool, WriteTool } from '../types';

export const PRICING_RULE = 'PricingRule';
export const COUPON_CODE = 'CouponCode';
export const DISCOUNT_KINDS = ['rate', 'percentage', 'amount'] as const;

// An unset amount limit is stored as 0: read it as no limit.
const money = (v: unknown) =>
  isPesa(v) && !v.isZero() ? moneyToString(v) : null;
const num = (v: unknown) =>
  v === null || v === undefined || v === 0 ? null : Number(v);

function serializeRule(doc: Doc) {
  const kind = doc.priceDiscountType as string;
  return {
    name: doc.name as string,
    title: doc.title as string,
    enabled: Boolean(doc.isEnabled),
    items: ((doc.appliedItems as Doc[]) ?? []).map((r) => ({
      item: r.item as string,
      unit: (r.unit as string) || null,
    })),
    discount: {
      kind,
      value:
        kind === 'percentage'
          ? String(doc.discountPercentage ?? 0)
          : moneyToString(
              kind === 'rate' ? doc.discountRate : doc.discountAmount
            ),
    },
    priority: Number(doc.priority ?? 1),
    couponOnly: Boolean(doc.isCouponCodeBased),
    minQuantity: num(doc.minQuantity),
    maxQuantity: num(doc.maxQuantity),
    minAmount: money(doc.minAmount),
    maxAmount: money(doc.maxAmount),
    validFrom: dateToISO(doc.validFrom),
    validTo: dateToISO(doc.validTo),
  };
}

const ruleFields = {
  title: s.string({
    max: 140,
    description: 'What the rule is, e.g. "10% off consulting in Q4".',
  }),
  items: s.array(
    s.object({
      item: s.string({
        max: 200,
        description: 'A sales item (for Sales or Both).',
      }),
      unit: s.optional(
        s.string({
          max: 100,
          description:
            "The item's stock unit, the only unit a rule applies in (another is refused); may be left out.",
        })
      ),
    }),
    { min: 1, max: 500 }
  ),
  discount: s.object({
    kind: s.enum(
      DISCOUNT_KINDS,
      'rate: the line rate becomes value; percentage: value % off the line; amount: value off per unit.'
    ),
    value: s.string({
      max: 30,
      isAmount: (discount) => discount.kind !== 'percentage',
      description:
        'A decimal string: the rate or amount in company currency, or the percentage (0–100).',
    }),
  }),
  priority: s.optional(
    s.int({
      min: 1,
      max: 20,
      description:
        'Default 1; the core picks the highest among rules that apply.',
    })
  ),
  couponOnly: s.optional(
    s.boolean('true: applies only with a coupon code naming it. Default false.')
  ),
  minQuantity: s.optional(s.quantity('Applies from this quantity on a line.')),
  maxQuantity: s.optional(s.quantity('Applies up to this quantity on a line.')),
  minAmount: s.optional(
    s.money({ description: 'Applies from this line amount.' })
  ),
  maxAmount: s.optional(
    s.money({ description: 'Applies up to this line amount.' })
  ),
  validFrom: s.optional(s.date('First day it applies, YYYY-MM-DD.')),
  validTo: s.optional(s.date('Last day it applies, YYYY-MM-DD.')),
};

type RuleInput = {
  title?: string;
  items?: { item: string; unit?: string }[];
  discount?: { kind: typeof DISCOUNT_KINDS[number]; value: string };
  priority?: number;
  couponOnly?: boolean;
  minQuantity?: number;
  maxQuantity?: number;
  minAmount?: string;
  maxAmount?: string;
  validFrom?: string;
  validTo?: string;
};

/** Field issues for a rule as it will be (`merged`: the input over the stored rule). */
async function ruleIssues(fyo: Fyo, merged: RuleInput): Promise<FieldIssue[]> {
  const issues: FieldIssue[] = [];
  for (const [i, it] of (merged.items ?? []).entries()) {
    const item = await loadRaw(fyo, 'Item', it.item);
    if (!item) {
      issues.push({
        field: `items[${i}].item`,
        message: `Item "${it.item}" does not exist`,
      });
    } else if (item.for === 'Purchases') {
      issues.push({
        field: `items[${i}].item`,
        message: `Item "${it.item}" is for Purchases; pricing rules apply to sales only`,
      });
    }
    // The core matches rules on a line's stock unit (getPricingRule), and
    // PricingRuleItem keeps the item's stock unit whatever is given, so a rule
    // is per stock unit (verifier-2 r25): another unit is refused, never
    // silently replaced.
    const stock = (item?.unit as string) || 'Unit';
    if (it.unit && item && it.unit !== stock) {
      issues.push({
        field: `items[${i}].unit`,
        message: `pricing rules apply per stock unit: give the rate or amount per ${stock}, the stock unit of "${it.item}" (not ${it.unit})`,
      });
    }
  }
  if (merged.discount) {
    const v = merged.discount.value.trim();
    const ok = /^\d+(\.\d{1,6})?$/.test(v) && Number(v) > 0;
    if (!ok) {
      issues.push({
        field: 'discount.value',
        message: 'must be a positive decimal string such as "10.00"',
      });
    } else if (merged.discount.kind === 'percentage' && Number(v) > 100) {
      issues.push({
        field: 'discount.value',
        message: 'a percentage is at most 100',
      });
    }
  }
  if (
    merged.minQuantity &&
    merged.maxQuantity &&
    merged.minQuantity > merged.maxQuantity
  ) {
    issues.push({
      field: 'minQuantity',
      message: 'must not be above maxQuantity',
    });
  }
  if (
    merged.minAmount &&
    merged.maxAmount &&
    fyo.pesa(merged.minAmount).gte(fyo.pesa(merged.maxAmount))
  ) {
    issues.push({ field: 'minAmount', message: 'must be below maxAmount' });
  }
  if (merged.validFrom && merged.validTo && merged.validFrom > merged.validTo) {
    issues.push({ field: 'validFrom', message: 'must not be after validTo' });
  }
  return issues;
}

/** Writes the input's fields onto the rule document. */
async function applyRule(fyo: Fyo, doc: Doc, input: RuleInput) {
  if (input.title !== undefined) await doc.set('title', input.title);
  if (input.items) {
    for (let i = ((doc.appliedItems as Doc[]) ?? []).length - 1; i >= 0; i--) {
      await doc.remove('appliedItems', i);
    }
    for (const it of input.items) {
      const unit =
        it.unit ??
        (((await loadRaw(fyo, 'Item', it.item))?.unit as string) || 'Unit');
      await doc.append('appliedItems', { item: it.item, unit });
    }
  }
  if (input.discount) {
    const { kind, value } = input.discount;
    await doc.set('discountType', 'Price Discount');
    await doc.set('priceDiscountType', kind);
    await doc.set('discountRate', fyo.pesa(kind === 'rate' ? value : 0));
    await doc.set('discountAmount', fyo.pesa(kind === 'amount' ? value : 0));
    await doc.set(
      'discountPercentage',
      kind === 'percentage' ? Number(value) : 0
    );
  }
  if (input.priority !== undefined)
    await doc.set('priority', String(input.priority));
  if (input.couponOnly !== undefined)
    await doc.set('isCouponCodeBased', input.couponOnly);
  if (input.minQuantity !== undefined)
    await doc.set('minQuantity', input.minQuantity);
  if (input.maxQuantity !== undefined)
    await doc.set('maxQuantity', input.maxQuantity);
  if (input.minAmount !== undefined)
    await doc.set('minAmount', fyo.pesa(input.minAmount));
  if (input.maxAmount !== undefined)
    await doc.set('maxAmount', fyo.pesa(input.maxAmount));
  if (input.validFrom !== undefined)
    await doc.set('validFrom', dateFromISO(input.validFrom));
  if (input.validTo !== undefined)
    await doc.set('validTo', dateFromISO(input.validTo));
}

const createRuleInput = s.object({ ...writeFields, ...ruleFields });

export const createPricingRuleTool: WriteTool = {
  name: 'create_pricing_rule',
  kind: 'write',
  description:
    'Create a pricing rule that lowers the price of named sales items: a fixed rate, a percentage off, or an amount off per unit, limited by quantity, amount, dates and priority, optionally only with a coupon code. Master data: posts nothing. Sales drafts apply enabled rules (and coupon-only rules with their code) when enablePricingRule is on; the draft and its approval name the rule per line. While a till is open (list_till_sessions), tell the owner before you make one: who approves the session sees it (`changedWhileOpen`), and a sale from before Pacioli 0.4.59 has no record of its price, so its session could stop (`salesWithoutRecord` of get_till_session; the answer names it too, in `tillSalesWithoutRecord`).',
  input: createRuleInput,
  async run(ctx, input: InferShape<typeof createRuleInput.shape>, call) {
    const { fyo } = ctx;
    if (
      call.reference &&
      (await loadRaw(fyo, PRICING_RULE, call.reference.name))
    ) {
      return {
        result: serializeRule(
          await loadDoc(fyo, PRICING_RULE, call.reference.name, 'name')
        ),
        reference: call.reference,
      };
    }
    const issues = await ruleIssues(fyo, input as RuleInput);
    if (issues.length) throw validationError(issues);
    const doc = fyo.doc.getNewDoc(PRICING_RULE, {
      isEnabled: true,
      priority: '1',
      roundingMethod: 'round',
    });
    await applyRule(fyo, doc, input as RuleInput);
    await doc.sync();
    const name = doc.name as string;
    await call.attach(PRICING_RULE, name);
    return {
      result: {
        ...serializeRule(await loadDoc(fyo, PRICING_RULE, name, 'name')),
        ...(await tillSalesNote(fyo)),
      },
      reference: { schemaName: PRICING_RULE, name },
    };
  },
};

const updateRuleInput = s.object({
  ...writeFields,
  name: s.string({ max: 140, description: 'Rule name, e.g. "PRLE-1001".' }),
  enabled: s.optional(s.boolean('false: the rule no longer applies.')),
  title: s.optional(ruleFields.title),
  items: s.optional(ruleFields.items),
  discount: s.optional(ruleFields.discount),
  priority: ruleFields.priority,
  couponOnly: ruleFields.couponOnly,
  minQuantity: ruleFields.minQuantity,
  maxQuantity: ruleFields.maxQuantity,
  minAmount: ruleFields.minAmount,
  maxAmount: ruleFields.maxAmount,
  validFrom: ruleFields.validFrom,
  validTo: ruleFields.validTo,
});

export const updatePricingRuleTool: WriteTool = {
  name: 'update_pricing_rule',
  kind: 'write',
  description:
    'Change a pricing rule: enable or disable it, or change its title, items (replaced as a list), discount, priority, coupon-only flag, limits or dates. Fields left out stay. Returns the rule before and after. Refused if it would make a coupon code naming it point at a rule that is not coupon-only. While a till is open (list_till_sessions), tell the owner before you change it: who approves the session sees it (`changedWhileOpen`), and a sale from before Pacioli 0.4.59 has no record of its price, so its session would stop (`salesWithoutRecord` of get_till_session; the answer names it too, in `tillSalesWithoutRecord`).',
  input: updateRuleInput,
  async run(ctx, input: InferShape<typeof updateRuleInput.shape>, call) {
    const { fyo } = ctx;
    const doc = await loadDoc(fyo, PRICING_RULE, input.name, 'name');
    const before = serializeRule(doc);
    const merged: RuleInput = {
      ...before,
      items:
        input.items ??
        before.items.map((i) => ({
          item: i.item,
          ...(i.unit ? { unit: i.unit } : {}),
        })),
      discount: input.discount ?? {
        kind: before.discount.kind as typeof DISCOUNT_KINDS[number],
        value: before.discount.value,
      },
      minQuantity: input.minQuantity ?? before.minQuantity ?? undefined,
      maxQuantity: input.maxQuantity ?? before.maxQuantity ?? undefined,
      minAmount: input.minAmount ?? before.minAmount ?? undefined,
      maxAmount: input.maxAmount ?? before.maxAmount ?? undefined,
      validFrom: input.validFrom ?? before.validFrom ?? undefined,
      validTo: input.validTo ?? before.validTo ?? undefined,
    };
    const issues = await ruleIssues(fyo, merged);
    if (
      input.couponOnly === false &&
      (await couponsFor(fyo, input.name)).length
    ) {
      issues.push({
        field: 'couponOnly',
        message: `Coupon codes name this rule (${(
          await couponsFor(fyo, input.name)
        ).join(', ')}); disable them first`,
      });
    }
    if (issues.length) throw validationError(issues);

    await applyRule(fyo, doc, input as RuleInput);
    if (input.enabled !== undefined) await doc.set('isEnabled', input.enabled);
    await call.attach(PRICING_RULE, input.name);
    await doc.sync();
    const after = serializeRule(
      await loadDoc(fyo, PRICING_RULE, input.name, 'name')
    );
    return {
      result: { ...after, before, ...(await tillSalesNote(fyo)) },
      reference: { schemaName: PRICING_RULE, name: input.name },
    };
  },
};

async function couponsFor(fyo: Fyo, rule: string): Promise<string[]> {
  const rows = (await fyo.db.getAllRaw(COUPON_CODE, {
    fields: ['name'],
    filters: { pricingRule: rule, isEnabled: true },
  })) as { name: string }[];
  return rows.map((r) => r.name);
}

export const getPricingRuleTool: ReadTool = {
  name: 'get_pricing_rule',
  kind: 'read',
  description: 'One pricing rule, with the coupon codes that name it.',
  input: s.object({ name: s.string({ max: 140, description: 'Rule name.' }) }),
  async run(ctx, input: { name: string }) {
    const rule = serializeRule(
      await loadDoc(ctx.fyo, PRICING_RULE, input.name, 'name')
    );
    const coupons = (await ctx.fyo.db.getAllRaw(COUPON_CODE, {
      fields: ['name'],
      filters: { pricingRule: input.name },
    })) as { name: string }[];
    return { ...rule, coupons: coupons.map((c) => c.name) };
  },
};

export const listPricingRulesTool: ReadTool = {
  name: 'list_pricing_rules',
  kind: 'read',
  description:
    'The pricing rules, by name: title, enabled, items, discount, priority, coupon-only, dates. Filter by item, or includeDisabled.',
  input: s.object({
    item: s.optional(
      s.string({ max: 200, description: 'Only rules on this item.' })
    ),
    includeDisabled: s.optional(s.boolean('Default false.')),
  }),
  async run(ctx, input: { item?: string; includeDisabled?: boolean }) {
    const rows = (await ctx.fyo.db.getAllRaw(PRICING_RULE, {
      fields: ['name'],
      orderBy: 'name',
      order: 'asc',
    })) as { name: string }[];
    const rules = [];
    for (const r of rows) {
      const rule = serializeRule(
        await loadDoc(ctx.fyo, PRICING_RULE, r.name, 'name')
      );
      if (!rule.enabled && !input.includeDisabled) continue;
      if (input.item && !rule.items.some((i) => i.item === input.item))
        continue;
      rules.push(rule);
    }
    return { count: rules.length, pricingRules: rules };
  },
};

function serializeCoupon(doc: Doc | Record<string, unknown>) {
  const maximumUse = Number(doc.maximumUse ?? 0);
  const used = Number(doc.used ?? 0);
  return {
    code: doc.name as string,
    name: doc.couponName as string,
    enabled: Boolean(doc.isEnabled),
    pricingRule: doc.pricingRule as string,
    minAmount: money(doc.minAmount),
    maxAmount: money(doc.maxAmount),
    validFrom: dateToISO(doc.validFrom),
    validTo: dateToISO(doc.validTo),
    maximumUse: maximumUse || null,
    used,
    remaining: maximumUse ? Math.max(0, maximumUse - used) : null,
  };
}

const createCouponInput = s.object({
  ...writeFields,
  code: s.string({
    max: 60,
    pattern: /^[A-Za-z0-9][A-Za-z0-9_-]*$/,
    patternHint: 'letters, digits, - and _',
    description: 'The code a customer gives, e.g. "AUTUMN10".',
  }),
  name: s.string({ max: 140, description: 'What the coupon is.' }),
  pricingRule: s.string({
    max: 140,
    description: 'A coupon-only pricing rule (couponOnly: true).',
  }),
  validFrom: s.date('First day it can be used.'),
  validTo: s.date('Last day it can be used.'),
  maximumUse: s.optional(
    s.int({
      min: 0,
      max: 1000000,
      description: 'How many invoices may use it; 0 or omitted: no limit.',
    })
  ),
  minAmount: s.optional(
    s.money({ description: 'Usable from this invoice total.' })
  ),
  maxAmount: s.optional(
    s.money({ description: 'Usable up to this invoice total.' })
  ),
});

export const createCouponCodeTool: WriteTool = {
  name: 'create_coupon_code',
  kind: 'write',
  description:
    'Create a coupon code for a coupon-only pricing rule, with its dates, amounts and use limit. Master data: posts nothing.',
  input: createCouponInput,
  async run(ctx, input: InferShape<typeof createCouponInput.shape>, call) {
    const { fyo } = ctx;
    if (
      call.reference &&
      (await loadRaw(fyo, COUPON_CODE, call.reference.name))
    ) {
      return {
        result: serializeCoupon(
          await loadDoc(fyo, COUPON_CODE, call.reference.name, 'code')
        ),
        reference: call.reference,
      };
    }
    // A code is read aloud or typed in any case: one equal ignoring letter
    // case is taken (verifier-2 r25 note 1, as for party names).
    const codes = (await fyo.db.getAllRaw(COUPON_CODE, {
      fields: ['name'],
    })) as { name: string }[];
    const same = codes.find(
      (c) => c.name.toLowerCase() === input.code.toLowerCase()
    );
    if (same) {
      throw conflict(
        same.name === input.code
          ? `Coupon code "${input.code}" already exists`
          : `Coupon code "${same.name}" already exists (codes are compared ignoring letter case)`,
        { field: 'code', existing: same.name }
      );
    }
    const issues: FieldIssue[] = [];
    const rule = await loadRaw(fyo, PRICING_RULE, input.pricingRule);
    if (!rule) {
      issues.push({
        field: 'pricingRule',
        message: `Pricing rule "${input.pricingRule}" does not exist`,
      });
    } else if (!rule.isCouponCodeBased) {
      issues.push({
        field: 'pricingRule',
        message: `Pricing rule "${input.pricingRule}" is not coupon-only; set couponOnly: true on it first`,
      });
    } else if (!rule.isEnabled) {
      issues.push({
        field: 'pricingRule',
        message: `Pricing rule "${input.pricingRule}" is disabled`,
      });
    }
    if (input.validFrom > input.validTo) {
      issues.push({ field: 'validFrom', message: 'must not be after validTo' });
    }
    if (
      input.minAmount &&
      input.maxAmount &&
      fyo.pesa(input.minAmount).gte(fyo.pesa(input.maxAmount))
    ) {
      issues.push({ field: 'minAmount', message: 'must be below maxAmount' });
    }
    if (issues.length) throw validationError(issues);

    const doc = fyo.doc.getNewDoc(COUPON_CODE, {
      name: input.code,
      couponName: input.name,
      isEnabled: true,
      pricingRule: input.pricingRule,
      validFrom: dateFromISO(input.validFrom),
      validTo: dateFromISO(input.validTo),
      maximumUse: input.maximumUse ?? 0,
      used: 0,
      ...(input.minAmount ? { minAmount: fyo.pesa(input.minAmount) } : {}),
      ...(input.maxAmount ? { maxAmount: fyo.pesa(input.maxAmount) } : {}),
    });
    await call.attach(COUPON_CODE, input.code);
    await doc.sync();
    return {
      result: serializeCoupon(
        await loadDoc(fyo, COUPON_CODE, input.code, 'code')
      ),
      reference: { schemaName: COUPON_CODE, name: input.code },
    };
  },
};

const updateCouponInput = s.object({
  ...writeFields,
  code: s.string({ max: 60, description: 'The coupon code.' }),
  enabled: s.optional(s.boolean('false: it can no longer be used.')),
  validTo: s.optional(s.date('A new last day.')),
  maximumUse: s.optional(
    s.int({
      min: 0,
      max: 1000000,
      description: '0: no limit. Not below the uses so far.',
    })
  ),
});

export const updateCouponCodeTool: WriteTool = {
  name: 'update_coupon_code',
  kind: 'write',
  description:
    'Enable or disable a coupon code, move its last day, or change its use limit (not below the uses so far). Returns it before and after. While a till is open (list_till_sessions), tell the owner before you change it: who approves the session sees it (`pricesPaid`), and a sale from before Pacioli 0.4.59 has no record of its price, so its session would stop (`salesWithoutRecord` of get_till_session; the answer names it too, in `tillSalesWithoutRecord`).',
  input: updateCouponInput,
  async run(ctx, input: InferShape<typeof updateCouponInput.shape>, call) {
    const { fyo } = ctx;
    const doc = await loadDoc(fyo, COUPON_CODE, input.code, 'code');
    const before = serializeCoupon(doc);
    const issues: FieldIssue[] = [];
    if (input.validTo && before.validFrom && input.validTo < before.validFrom) {
      issues.push({
        field: 'validTo',
        message: `must not be before validFrom (${before.validFrom})`,
      });
    }
    if (input.maximumUse && input.maximumUse < before.used) {
      issues.push({
        field: 'maximumUse',
        message: `must not be below the ${before.used} use(s) so far`,
      });
    }
    if (issues.length) throw validationError(issues);
    if (input.enabled !== undefined) await doc.set('isEnabled', input.enabled);
    if (input.validTo) await doc.set('validTo', dateFromISO(input.validTo));
    if (input.maximumUse !== undefined)
      await doc.set('maximumUse', input.maximumUse);
    await call.attach(COUPON_CODE, input.code);
    await doc.sync();
    const after = serializeCoupon(
      await loadDoc(fyo, COUPON_CODE, input.code, 'code')
    );
    return {
      result: { ...after, before, ...(await tillSalesNote(fyo)) },
      reference: { schemaName: COUPON_CODE, name: input.code },
    };
  },
};

export const listCouponCodesTool: ReadTool = {
  name: 'list_coupon_codes',
  kind: 'read',
  description:
    'The coupon codes: rule, dates, amounts, use limit, uses so far and remaining. Filter by pricingRule, or includeDisabled.',
  input: s.object({
    pricingRule: s.optional(s.string({ max: 140 })),
    includeDisabled: s.optional(s.boolean('Default false.')),
  }),
  async run(ctx, input: { pricingRule?: string; includeDisabled?: boolean }) {
    const rows = (await ctx.fyo.db.getAllRaw(COUPON_CODE, {
      fields: [
        'name',
        'couponName',
        'isEnabled',
        'pricingRule',
        'minAmount',
        'maxAmount',
        'validFrom',
        'validTo',
        'maximumUse',
        'used',
      ],
      filters: input.pricingRule ? { pricingRule: input.pricingRule } : {},
      orderBy: 'name',
      order: 'asc',
    })) as Record<string, unknown>[];
    const coupons = rows
      .map((r) =>
        serializeCoupon({
          ...r,
          minAmount: r.minAmount ? ctx.fyo.pesa(r.minAmount as string) : null,
          maxAmount: r.maxAmount ? ctx.fyo.pesa(r.maxAmount as string) : null,
        })
      )
      .filter((c) => c.enabled || input.includeDisabled);
    return { count: coupons.length, couponCodes: coupons };
  },
};
