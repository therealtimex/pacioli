/**
 * Issue 325: a till session is approved at the prices its customers paid.
 *
 * Before a sale posts, its pricing is checked again (tools/pricingApply.ts):
 * a rule, coupon or program that changed since makes it stale. A draft is
 * then updated; a till sale can't be, as its customer has paid and left. So
 * the till writes down, with the sale, what it was priced with (an
 * `AuditRecord` of kind `TillSalePriced`), and a session's batch goes on when
 * that record proves the price: `judgeTillPrices`.
 *
 * Without a record, or where the sale isn't what its record says, it is
 * refused as before. The record isn't signed. It lets a person decide, who
 * is shown what changed; it never approves anything.
 */
import { AsyncLocalStorage } from 'async_hooks';
import type { Fyo } from 'fyo';
import type { RawValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import type { Money } from 'pesa';
import type { CouponCode } from 'models/baseModels/CouponCode/CouponCode';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import type { InvoiceItem } from 'models/baseModels/InvoiceItem/InvoiceItem';
import type { PricingRule } from 'models/baseModels/PricingRule/PricingRule';
import { pricingRuleBasis } from 'models/helpers';
import {
  SALE_PRICED_KIND,
  withSalePricedPermit,
} from 'models/inventory/Point of Sale/salePricedRecord';
import { audit } from 'models/inventory/Point of Sale/tillSessionCore';
import { contentHashOf } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import packageJson from '../../package.json';
import {
  approvalContent,
  contentMatches,
  pricingDependent,
} from '../approvals';
import { AgentToolError } from '../errors';
import { loadDoc } from '../helpers';
import { moneyToString } from '../money';
import {
  DriftLine,
  PricingTerms,
  ProgramTerms,
  RuleKind,
  pricingDriftFacts,
} from '../tools/pricingApply';

/** A row as the database has it. */
type Raw = Record<string, unknown>;

/** What decides a price, and so what counts as a change of it. */
const TERMS = {
  PricingRule: [
    'isEnabled',
    'discountType',
    'priceDiscountType',
    'discountRate',
    'discountPercentage',
    'discountAmount',
    'isCouponCodeBased',
    'minQuantity',
    'maxQuantity',
    'minAmount',
    'maxAmount',
    'validFrom',
    'validTo',
  ],
  CouponCode: [
    'isEnabled',
    'pricingRule',
    'minAmount',
    'maxAmount',
    'validFrom',
    'validTo',
  ],
  LoyaltyProgram: ['isEnabled', 'disabledByUsage'],
} as const;
type TermsSchema = keyof typeof TERMS;
const TITLE: Partial<Record<TermsSchema, string>> = { PricingRule: 'title' };

/** What a sale was priced with, as its record keeps it (`after`). */
interface SalePrices {
  v: 1;
  /** Pacioli's version when it was sold. */
  by: string;
  /** Of the sale as saved: what the session's batch signs. */
  contentHash: string;
  /**
   * The names of the content's fields, of the invoice and of its lines. A
   * later version may sign more of them: the sale is then compared in the
   * shape it had, as an approval is (`contentMatches`).
   */
  fields: { invoice: string[]; line: string[] };
  /** The rule of each item, and the item before any rule. */
  rules: { item: string; quantity: number; amount: string; rule: Raw }[];
  coupons: Raw[];
  program: Raw | null;
  points: number;
  lines: {
    item: string;
    quantity: number;
    rate: string;
    discountPercent: number;
    discount: string;
  }[];
  total: string;
}
type Kept = {
  session: string;
  invoice: string;
  at: string;
  prices: SalePrices;
};

const rowOf = async (
  fyo: Fyo,
  schemaName: TermsSchema,
  name: string
): Promise<Raw | null> => {
  const title = TITLE[schemaName];
  const [row] = (await fyo.db.getAllRaw(schemaName, {
    fields: [
      'name',
      ...(title ? [title] : []),
      ...TERMS[schemaName],
      'created',
      'modified',
    ],
    filters: { name },
  })) as Raw[];
  return row ?? null;
};

/** A kept row as the document would have it: money, dates and checks. */
const revived = (fyo: Fyo, schemaName: TermsSchema, row: Raw) =>
  fyo.db.converter.toDocValueMap(
    schemaName,
    Object.fromEntries(
      ['name', ...TERMS[schemaName]].map((f) => [f, row[f] ?? null])
    ) as RawValueMap
  ) as Raw;

const isSame = (schemaName: TermsSchema, a: Raw, b: Raw) =>
  (TERMS[schemaName] as readonly string[]).every(
    (f) => (a[f] ?? null) === (b[f] ?? null)
  );

const at = (value: unknown) => new Date(String(value)).getTime();

/* ------------------------------------------------------------------ */
/* Written with the sale                                               */
/* ------------------------------------------------------------------ */

/**
 * Keeps what the sale `invoice` was priced with, in the transaction that
 * records the sale: both are there, or neither. Nothing for a sale without a
 * rule, coupon or points.
 */
export async function keepSalePrices(
  fyo: Fyo,
  session: string,
  invoice: string
): Promise<void> {
  // As stored: what the batch will read and sign.
  const doc = await loadDoc(
    fyo,
    ModelNameEnum.SalesInvoice,
    invoice,
    'invoice'
  );
  const content = approvalContent(doc, 'submit');
  if (!pricingDependent(content)) return;
  try {
    const prices = await pricesOf(fyo, doc, content);
    await withSalePricedPermit(fyo, { session, invoice }, () =>
      audit(fyo, {
        at: new Date().toISOString(),
        session,
        kind: SALE_PRICED_KIND,
        tag: `priced-${invoice}`,
        invoice,
        after: prices,
        note: { invoice },
      })
    );
  } catch (error) {
    throw new AgentToolError(
      'EXECUTION_ERROR',
      "The sale wasn't recorded. Try again.",
      {
        reason: 'SALE_NOT_RECORDED',
        cause: error instanceof Error ? error.message : String(error),
      }
    );
  }
}

async function pricesOf(fyo: Fyo, doc: Doc, content: Raw): Promise<SalePrices> {
  const lines = ((doc.items as Doc[]) ?? []).filter((r) => !r.isFreeItem);
  const rules: SalePrices['rules'] = [];
  for (const d of (doc.pricingRuleDetail as Doc[]) ?? []) {
    const item = d.referenceItem as string;
    const line = lines.find((r) => r.item === item);
    if (!line || rules.some((r) => r.item === item)) continue;
    const rule = await rowOf(fyo, 'PricingRule', d.referenceName as string);
    if (!rule) continue;
    const basis = await pricingRuleBasis(
      doc as unknown as Invoice,
      line as unknown as InvoiceItem
    );
    rules.push({
      item,
      quantity: basis.quantity,
      amount: moneyToString(basis.amount),
      rule,
    });
  }
  const coupons: Raw[] = [];
  for (const c of (doc.coupons as Doc[]) ?? []) {
    const coupon = await rowOf(fyo, 'CouponCode', c.coupons as string);
    if (coupon) coupons.push(coupon);
  }
  const redeems = Boolean(doc.redeemLoyaltyPoints && doc.loyaltyProgram);
  return {
    v: 1,
    by: packageJson.pacioliVersion,
    contentHash: contentHashOf(content),
    fields: {
      invoice: Object.keys(content),
      line: [...new Set((content.items as Raw[]).flatMap(Object.keys))],
    },
    rules,
    coupons,
    program: redeems
      ? await rowOf(fyo, 'LoyaltyProgram', doc.loyaltyProgram as string)
      : null,
    points: redeems ? Number(doc.loyaltyPoints ?? 0) : 0,
    lines: lines.map((r) => ({
      item: r.item as string,
      quantity: Number(r.quantity),
      rate: moneyToString(r.rate),
      discountPercent: Number(r.itemDiscountPercent ?? 0),
      discount: moneyToString(r.itemDiscountAmount ?? fyo.pesa(0)),
    })),
    total: moneyToString(doc.grandTotal),
  };
}

/* ------------------------------------------------------------------ */
/* Read                                                                */
/* ------------------------------------------------------------------ */

/** The records of a sale, or of a session's sales, that can be read. */
async function recordsOf(
  fyo: Fyo,
  of: { invoice: string } | { session: string }
): Promise<{ found: number; kept: Kept[] }> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['targetName', 'referenceName', 'after', 'created'],
    filters: {
      kind: SALE_PRICED_KIND,
      ...('invoice' in of
        ? {
            referenceType: ModelNameEnum.SalesInvoice,
            referenceName: of.invoice,
          }
        : { targetType: ModelNameEnum.TillSession, targetName: of.session }),
    },
    orderBy: 'created',
    order: 'asc',
  })) as Raw[];
  const kept: Kept[] = [];
  for (const r of rows) {
    try {
      const prices = JSON.parse(String(r.after)) as SalePrices;
      if (
        prices?.v !== 1 ||
        ![prices.rules, prices.coupons, prices.lines].every(Array.isArray)
      )
        continue;
      kept.push({
        session: String(r.targetName),
        invoice: String(r.referenceName),
        at: String(r.created),
        prices,
      });
    } catch {
      // It proves nothing: the sale is judged as one without a record.
    }
  }
  return { found: rows.length, kept };
}

/** Whether the sale is still the one that was recorded. */
function isAsRecorded({ prices }: Kept, doc: Doc): boolean {
  const now = approvalContent(doc, 'submit');
  const { invoice = [], line = [] } = prices.fields ?? {};
  const named = (fields: string[]) =>
    Object.fromEntries(fields.map((f) => [f, null]));
  const snapshot = {
    ...named(invoice),
    schemaName: now.schemaName,
    items: [named(line)],
  };
  return contentMatches({ contentHash: prices.contentHash, snapshot }, now);
}

/** The record as what the sale's pricing is checked against. */
function termsOf(fyo: Fyo, { prices }: Kept): PricingTerms {
  const ruleOf = (name: string, item: string) =>
    prices.rules.find((r) => r.item === item && r.rule.name === name);
  return {
    rule: (name, item) => {
      const kept = ruleOf(name, item);
      return Promise.resolve(
        kept
          ? (revived(fyo, 'PricingRule', kept.rule) as unknown as PricingRule)
          : null
      );
    },
    coupon: (code) => {
      const kept = prices.coupons.find((c) => c.name === code);
      return Promise.resolve(
        kept
          ? (revived(fyo, 'CouponCode', kept) as unknown as CouponCode)
          : null
      );
    },
    program: (name) =>
      Promise.resolve(
        prices.program?.name === name
          ? (revived(fyo, 'LoyaltyProgram', prices.program) as ProgramTerms)
          : null
      ),
    basis: (line) => {
      const kept = prices.rules.find((r) => r.item === line.item);
      return Promise.resolve({
        quantity: Number(kept?.quantity ?? 0),
        amount: fyo.pesa(String(kept?.amount ?? 0)),
      });
    },
    // How many points are left is asked of the books only.
    balance: () => Promise.resolve(prices.points),
  };
}

/* ------------------------------------------------------------------ */
/* Judged                                                              */
/* ------------------------------------------------------------------ */

/** A rule's discount: what a page words. */
export type DiscountView = { kind: RuleKind | 'freeItems'; value: string };

/** Something that changed since a sale, which posts at the price paid. */
export interface PricePaid {
  kind: 'rule' | 'coupon' | 'loyaltyProgram';
  name: string;
  title: string;
  item: string | null;
  /** A rule's discount when the sale was made. */
  atSale: DiscountView | null;
  now: {
    state: 'changed' | 'off' | 'notApplicable';
    discount: DiscountView | null;
  };
  /** Null for a coupon or program that no agent's call changed. */
  changedAt: string | null;
  /** The agent as its call named itself; null when it wasn't one. */
  changedBy: string | null;
  sales: string[];
  total: string;
}

/** Why a till sale's record didn't let it go on. */
export type NoProof = 'noRecord' | 'saleChanged';

/**
 * Which reasons in `drift` still stop the till sale `doc`, a sale of the
 * session whose batch is asked about, and which only changed after it.
 */
export async function judgeTillPrices(
  fyo: Fyo,
  doc: Doc,
  drift: DriftLine[],
  session: string | null
): Promise<{ stops: DriftLine[]; paid: PricePaid[]; noProof: NoProof | null }> {
  const stopped = (noProof: NoProof | null = null) => ({
    stops: drift,
    paid: [],
    noProof,
  });
  if (
    !drift.length ||
    !session ||
    doc.tillSession !== session ||
    doc.returnAgainst
  )
    return stopped();
  const canStand = drift.filter((d) => subjectOf(d));
  if (!canStand.length) return stopped();

  const { found, kept } = await recordsOf(fyo, { invoice: String(doc.name) });
  if (!found || (found === 1 && !kept.length)) return stopped('noRecord');
  const [record] = kept;
  if (found !== 1 || record.session !== session) return stopped('saleChanged');
  // The same check, with the rules as they were: they give this price.
  if (
    !isAsRecorded(record, doc) ||
    (await pricingDriftFacts(fyo, doc, [], termsOf(fyo, record))).length
  )
    // Another version may read a sale otherwise: then nobody changed it.
    return stopped(
      record.prices.by === packageJson.pacioliVersion
        ? 'saleChanged'
        : 'noRecord'
    );

  const paid: PricePaid[] = [];
  const stops = drift.filter((d) => !subjectOf(d));
  for (const d of canStand) {
    const change = await changeSince(fyo, doc, record, d);
    if (change) paid.push(change);
    else stops.push(d);
  }
  return { stops, paid: stops.length ? [] : paid, noProof: null };
}

/**
 * A session's sales whose rule, coupon or program isn't as their records have
 * it: the only ones that something changed after. Quick: for a page.
 */
export async function changedAfterSale(
  fyo: Fyo,
  session: string
): Promise<Set<string>> {
  const now = new Map<string, Promise<Raw | null>>();
  const isAsNow = async (schemaName: TermsSchema, then: Raw) => {
    const name = String(then.name);
    const key = JSON.stringify([schemaName, name]);
    if (!now.has(key)) now.set(key, rowOf(fyo, schemaName, name));
    const row = await now.get(key)!;
    return row !== null && isSame(schemaName, then, row);
  };
  const out = new Set<string>();
  for (const { invoice, prices } of (await recordsOf(fyo, { session })).kept) {
    const terms: [TermsSchema, Raw][] = [
      ...prices.rules.map((r): [TermsSchema, Raw] => ['PricingRule', r.rule]),
      ...prices.coupons.map((c): [TermsSchema, Raw] => ['CouponCode', c]),
    ];
    if (prices.program) terms.push(['LoyaltyProgram', prices.program]);
    for (const [schemaName, then] of terms)
      if (!(await isAsNow(schemaName, then))) out.add(invoice);
  }
  return out;
}

/** What a reason is about, when it can be a change made after the sale. */
function subjectOf({ fact }: DriftLine) {
  if (fact.kind === 'rule')
    return fact.state === 'changed' ||
      fact.state === 'off' ||
      fact.state === 'notApplicable'
      ? {
          kind: fact.kind,
          schemaName: 'PricingRule' as const,
          name: fact.rule,
          item: fact.item,
          state: fact.state,
        }
      : null;
  if (fact.kind === 'coupon')
    return fact.state === 'off' || fact.state === 'notApplicable'
      ? {
          kind: fact.kind,
          schemaName: 'CouponCode' as const,
          name: fact.code,
          item: null,
          state: fact.state,
        }
      : null;
  if (fact.kind === 'loyaltyProgram' && fact.state === 'off')
    return {
      kind: fact.kind,
      schemaName: 'LoyaltyProgram' as const,
      name: fact.program,
      item: null,
      state: fact.state,
    };
  return null;
}

/** The change behind `line`; null when nothing differs from the record. */
async function changeSince(
  fyo: Fyo,
  doc: Doc,
  record: Kept,
  line: DriftLine
): Promise<PricePaid | null> {
  const about = subjectOf(line)!;
  const { prices } = record;
  const { schemaName, name, item } = about;
  const then =
    schemaName === 'PricingRule'
      ? prices.rules.find((r) => r.item === item)?.rule
      : schemaName === 'CouponCode'
      ? prices.coupons.find((c) => c.name === name)
      : prices.program;
  const now = await rowOf(fyo, schemaName, name);
  if (!then || !now || isSame(schemaName, then, now)) return null;
  const isRule = schemaName === 'PricingRule';
  // A coupon's or program's `modified` also moves when it is used.
  const call = isRule
    ? await callThatChanged(fyo, schemaName, name, now.modified)
    : (await callsOn(fyo, schemaName, name)).filter(
        (c) => c.to > at(record.at)
      )[0];
  return {
    kind: about.kind,
    name,
    title: String(now.title || name),
    item,
    atSale: isRule ? discountOf(fyo, then) : null,
    now: { state: about.state, discount: isRule ? discountOf(fyo, now) : null },
    changedAt: isRule
      ? new Date(at(now.modified)).toISOString()
      : call
      ? new Date(call.to).toISOString()
      : null,
    changedBy: call?.agentId ?? null,
    sales: [String(doc.name)],
    total: moneyToString(doc.grandTotal),
  };
}

function discountOf(fyo: Fyo, rule: Raw): DiscountView {
  if (rule.discountType !== 'Price Discount')
    return { kind: 'freeItems', value: '' };
  const kind = rule.priceDiscountType as RuleKind;
  return {
    kind,
    value:
      kind === 'percentage'
        ? String(Number(rule.discountPercentage ?? 0))
        : moneyToString(
            fyo.pesa(
              String(
                (kind === 'rate' ? rule.discountRate : rule.discountAmount) ?? 0
              )
            )
          ),
  };
}

interface Call {
  agentId: string;
  from: number;
  to: number;
  response: Raw;
}

/** The agents' calls that wrote this rule, coupon or program, in order. */
async function callsOn(
  fyo: Fyo,
  referenceType: TermsSchema,
  referenceName: string
): Promise<Call[]> {
  const rows = (await fyo.db.getAllRaw('AgentToolCall', {
    fields: ['agentId', 'response', 'created', 'completedAt'],
    filters: { referenceType, referenceName, status: 'completed' },
  })) as Raw[];
  return rows
    .map((c) => {
      let response: Raw = {};
      try {
        response = (JSON.parse(String(c.response)) as Raw) ?? {};
      } catch {
        // Who it was, and when, is known without it.
      }
      return {
        agentId: String(c.agentId),
        from: at(c.created),
        to: at(c.completedAt),
        response,
      };
    })
    .sort((a, b) => a.from - b.from);
}

/** The agent's call that made the change stamped `modified`. */
const callThatChanged = async (
  fyo: Fyo,
  schemaName: TermsSchema,
  name: string,
  modified: unknown
): Promise<Call | undefined> =>
  (await callsOn(fyo, schemaName, name)).find(
    (c) => c.from <= at(modified) && at(modified) <= c.to
  );

/* ------------------------------------------------------------------ */
/* Changed before the sale                                             */
/* ------------------------------------------------------------------ */

/**
 * A rule somebody made or changed while the till was open, before sales that
 * used it. Nothing is wrong with those sales, and nothing is refused: the
 * person who approves the session is told.
 */
export interface ChangedWhileOpen {
  name: string;
  title: string;
  item: string;
  changedAt: string;
  changedBy: string | null;
  /**
   * Null for a rule made then, one that was off, one whose discount is the
   * same, and where nobody knows what it was.
   */
  before: DiscountView | null;
  isNew: boolean;
  atSale: DiscountView;
  sales: string[];
  firstSaleAt: string;
  /** How much less the customers paid, before tax; below zero: more. */
  lessPaid: string | null;
  /**
   * The same against no rule at all: known for a rule made then too, where
   * `lessPaid` is null. Another rule could have given its own discount.
   */
  lessThanWithoutRule: string | null;
}

export async function changedWhileOpen(
  fyo: Fyo,
  session: string,
  sales: string[]
): Promise<ChangedWhileOpen[]> {
  const { kept } = await recordsOf(fyo, { session });
  if (!kept.length) return [];
  const [opened] = (await fyo.db.getAllRaw(ModelNameEnum.TillSession, {
    fields: ['openedAt'],
    filters: { name: session },
  })) as Raw[];
  const openedAt = at(opened?.openedAt);
  const calls = new Map<string, Call[]>();
  const out = new Map<string, ChangedWhileOpen | null>();
  for (const k of kept) {
    if (!sales.includes(k.invoice)) continue;
    for (const { item, rule, quantity, amount } of k.prices.rules) {
      const changed = at(rule.modified);
      if (!(changed > openedAt)) continue;
      const name = String(rule.name);
      const key = JSON.stringify([name, item, rule.modified]);
      if (!calls.has(name))
        calls.set(name, await callsOn(fyo, 'PricingRule', name));
      if (!out.has(key))
        out.set(
          key,
          changeBefore(fyo, k, item, rule, calls.get(name)!, openedAt)
        );
      const row = out.get(key);
      if (!row || row.sales.includes(k.invoice)) continue;
      row.sales.push(k.invoice);
      const [a, b] = [row.before, row.atSale].map((d) =>
        d ? discountIn(fyo, d, quantity, amount) : null
      );
      row.lessPaid =
        a && b && row.lessPaid !== null
          ? moneyToString(fyo.pesa(row.lessPaid).add(b).sub(a))
          : null;
      row.lessThanWithoutRule =
        b && row.lessThanWithoutRule !== null
          ? moneyToString(fyo.pesa(row.lessThanWithoutRule).add(b))
          : null;
    }
  }
  return [...out.values()].filter((r): r is ChangedWhileOpen => !!r);
}

/** Null when only its title, or nothing that decides a price, changed. */
function changeBefore(
  fyo: Fyo,
  { at: soldAt }: Kept,
  item: string,
  rule: Raw,
  calls: Call[],
  openedAt: number
): ChangedWhileOpen | null {
  const its = calls.filter(
    (c) => c.to > openedAt && c.from <= at(rule.modified)
  );
  const last = its[its.length - 1];
  const isNew = at(rule.created) > openedAt;
  const before = isNew ? undefined : (its[0]?.response.before as Raw);
  const terms = (r: Raw) =>
    JSON.stringify({ ...r, title: null, before: null, items: null });
  if (before && last && terms(before) === terms(last.response)) return null;
  // The amount says something only where the discount alone was changed.
  const isDiscountOnly =
    before &&
    last &&
    terms({ ...before, discount: null }) ===
      terms({ ...last.response, discount: null });
  const was = (before?.discount as DiscountView) ?? null;
  const now = discountOf(fyo, rule);
  // "From 10% to 10%" would say nothing: it was off, or its limits changed.
  const isOther =
    before?.enabled !== false &&
    was &&
    (was.kind !== now.kind || Number(was.value) !== Number(now.value));
  return {
    name: String(rule.name),
    title: String(rule.title || rule.name),
    item,
    changedAt: new Date(at(rule.modified)).toISOString(),
    changedBy: last?.agentId ?? null,
    before: isOther ? was : null,
    isNew,
    atSale: now,
    sales: [],
    firstSaleAt: new Date(at(soldAt)).toISOString(),
    lessPaid: isDiscountOnly ? '0' : null,
    lessThanWithoutRule: '0',
  };
}

/** What a rule takes off an item's lines; null where it can't be told. */
function discountIn(
  fyo: Fyo,
  { kind, value }: DiscountView,
  quantity: number,
  amount: string
): Money | null {
  const whole = fyo.pesa(amount);
  if (kind === 'percentage') return whole.percent(Number(value));
  if (kind === 'rate') return whole.sub(fyo.pesa(value).mul(quantity));
  // Off each unit, as the core takes it.
  return kind === 'amount' ? fyo.pesa(value).mul(quantity) : null;
}

/** One row for each thing that changed, over all sales it touches. */
export function groupPaid(fyo: Fyo, all: PricePaid[]): PricePaid[] {
  const out = new Map<string, PricePaid>();
  for (const p of all) {
    const key = JSON.stringify([p.kind, p.name, p.item, p.atSale, p.now]);
    const seen = out.get(key);
    if (!seen) {
      out.set(key, { ...p, sales: [...p.sales] });
      continue;
    }
    for (const [i, sale] of p.sales.entries()) {
      if (seen.sales.includes(sale)) continue;
      seen.sales.push(sale);
      if (i === 0)
        seen.total = moneyToString(fyo.pesa(seen.total).add(fyo.pesa(p.total)));
    }
  }
  return [...out.values()];
}

/* ------------------------------------------------------------------ */
/* Told                                                                */
/* ------------------------------------------------------------------ */

const some = (names: string[]) =>
  names.length > 5
    ? `${names.slice(0, 5).join(', ')} and ${names.length - 5} more`
    : names.join(', ');

/** For the agent: what a till sale's record, or the lack of it, asks for. */
export function noProofWords(
  its: { name: string; noProof?: NoProof | null }[]
): string {
  const of = (why: NoProof) =>
    its.filter((n) => n.noProof === why).map((n) => n.name);
  const [none, changed] = [of('noRecord'), of('saleChanged')];
  return [
    changed.length
      ? `${some(changed)} ${
          changed.length === 1 ? "isn't" : "aren't"
        } what the till recorded. Tell the owner, and change nothing.`
      : '',
    none.length
      ? `Pacioli has no record it can read of what ${some(none)} ${
          none.length === 1 ? 'was' : 'were'
        } priced with. Tell the owner: they can have the rule, coupon or program put back as it was, approve and post the session, and then have it changed again. Change it only when they ask for it, and while no till is open (list_till_sessions), as it would sell at the old price. Other drafts with that rule, coupon or program may have to be updated afterwards.`
      : '',
  ]
    .filter(Boolean)
    .join(' ');
}

const collecting = new AsyncLocalStorage<PricePaid[]>();

/** Runs a batch's posting; `into` gets what posted at the price paid. */
export const collectingPaid = <T>(into: PricePaid[], fn: () => Promise<T>) =>
  collecting.run(into, fn);
export const notePaid = (paid: PricePaid[]) => {
  collecting.getStore()?.push(...paid);
};
