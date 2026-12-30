/**
 * Drafts a person makes in the UI (#11), a journal entry or an invoice: the
 * form's state, the checks the page makes before sending, and the body it
 * sends to POST /api/ui/drafts/<kind>. No Vue, no DOM.
 *
 * The page's checks mirror the core's so the Human hears about a problem at
 * the field before saving: two lines at least, one account per line, one
 * side per line, amounts plain and within the currency's decimals, and
 * debits equal to credits. Accounts and parties are the core's to judge
 * (it knows the chart and the party roles): its field errors come back
 * from the route and are shown at the same fields (serverIssues).
 *
 * Invoices: the party, the items and their tax are the core's to judge as
 * well; the page checks that each line has an item, a quantity above zero
 * and a rate. Taxes and totals are the core's: the confirm step shows the
 * request's stored content, never a sum made here.
 */
import { dimensionRefusalKey } from './dimensions';
import { discountBody, discountIssue } from './invoiceDiscount';
import type { DiscountForm } from './invoiceDiscount';
import { sgGstRefusalWords } from './sgGst';
import { toUnits, unitsToString } from './money';
import {
  PRICE_DECIMALS,
  priceReading,
  typedIssue,
  typedValue,
} from './typedNumber';
import type { Marks, TypedIssue } from './typedNumber';
import { isVietnam } from './vatReturn';

export interface JournalLineForm {
  account: string;
  party: string;
  debit: string;
  credit: string;
  /** #42 P4 step 3: '' leaves it to the core's default (the account's). */
  costCenter?: string;
  /** '' or missing for none. */
  project?: string;
  /** #90: a pack company's donor restriction; '' for without. */
  donorRestriction?: string;
}

/** #42: a line's cost centre and project, only those set. */
export function lineDimensions(l: { costCenter?: string; project?: string }): {
  costCenter?: string;
  project?: string;
} {
  const cc = (l.costCenter ?? '').trim();
  const pj = (l.project ?? '').trim();
  return { ...(cc ? { costCenter: cc } : {}), ...(pj ? { project: pj } : {}) };
}

export interface JournalForm {
  date: string;
  userRemark: string;
  referenceNumber: string;
  lines: JournalLineForm[];
}

export function emptyLine(): JournalLineForm {
  return {
    account: '',
    party: '',
    debit: '',
    credit: '',
    costCenter: '',
    project: '',
  };
}

export function newJournalForm(today: string): JournalForm {
  return {
    date: today,
    userRemark: '',
    referenceNumber: '',
    lines: [emptyLine(), emptyLine()],
  };
}

/** Totals as exact decimals, and whether they balance. */
export function journalTotals(
  lines: JournalLineForm[],
  decimals: number
): {
  debit: string;
  credit: string;
  difference: string;
  balanced: boolean;
} {
  let debit = 0n;
  let credit = 0n;
  for (const l of lines) {
    debit += toUnits(typedValue(l.debit, decimals)) ?? 0n;
    credit += toUnits(typedValue(l.credit, decimals)) ?? 0n;
  }
  return {
    debit: unitsToString(debit),
    credit: unitsToString(credit),
    difference: unitsToString(debit - credit),
    balanced: debit === credit && debit > 0n,
  };
}

export interface FormIssue {
  /** "date", "lines", or "lines[2].debit" (the route's own field paths). */
  field: string;
  /** An i18n key, or the core's own message when it came from the server. */
  key?: string;
  message?: string;
  params?: Record<string, string | number>;
  /**
   * ui r176 (agent r222): the refusal's code and its facts, from
   * `details.issues[k]`, so the page can say it in the owner's words
   * (lineRefusalWords); the agent's message stays the fallback.
   */
  code?: string;
  facts?: Record<string, unknown>;
}

/** Problems the page can see before saving; empty when it may be sent. */
export function journalIssues(
  form: JournalForm,
  decimals: number
): FormIssue[] {
  const out: FormIssue[] = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date))
    out.push({ field: 'date', key: 'draft.issue.date' });
  const used = form.lines.filter(
    (l) =>
      l.account.trim() || l.debit.trim() || l.credit.trim() || l.party.trim()
  );
  if (used.length < 2)
    out.push({ field: 'lines', key: 'draft.issue.twoLines' });
  form.lines.forEach((l, i) => {
    const blank = !(
      l.account.trim() ||
      l.debit.trim() ||
      l.credit.trim() ||
      l.party.trim()
    );
    if (blank) return;
    const at = `lines[${i}]`;
    if (!l.account.trim())
      out.push({ field: `${at}.account`, key: 'draft.issue.account' });
    for (const side of ['debit', 'credit'] as const) {
      const issue = typedIssue(l[side], decimals);
      if (issue) out.push({ field: `${at}.${side}`, ...issue });
    }
    const d = toUnits(typedValue(l.debit, decimals)) ?? 0n;
    const c = toUnits(typedValue(l.credit, decimals)) ?? 0n;
    if (d > 0n && c > 0n)
      out.push({ field: `${at}.credit`, key: 'draft.issue.oneSide' });
    else if (
      d === 0n &&
      c === 0n &&
      !typedIssue(l.debit, decimals) &&
      !typedIssue(l.credit, decimals)
    )
      out.push({ field: `${at}.debit`, key: 'draft.issue.amount' });
  });
  const totals = journalTotals(used, decimals);
  if (
    used.length >= 2 &&
    !totals.balanced &&
    !out.some((o) => o.field.startsWith('lines['))
  )
    out.push({
      field: 'lines',
      key: 'draft.issue.balance',
      params: {
        debit: totals.debit,
        credit: totals.credit,
        difference: totals.difference,
      },
    });
  return out;
}

/** The body for POST /api/ui/drafts/journal-entry (blank lines left out). */
export function journalBody(
  form: JournalForm,
  draftedBy: string,
  idempotencyKey: string,
  decimals: number
): Record<string, unknown> {
  const lines = form.lines
    .filter((l) => l.account.trim() || l.debit.trim() || l.credit.trim())
    .map((l) => {
      const debit = typedValue(l.debit, decimals);
      return {
        account: l.account.trim(),
        ...((toUnits(debit) ?? 0n) > 0n
          ? { debit }
          : { credit: typedValue(l.credit, decimals) }),
        ...(l.party.trim() ? { party: l.party.trim() } : {}),
        ...lineDimensions(l),
        ...(l.donorRestriction?.trim()
          ? { donorRestriction: l.donorRestriction.trim() }
          : {}),
      };
    });
  return {
    draftedBy,
    idempotencyKey,
    date: form.date,
    ...(form.userRemark.trim() ? { userRemark: form.userRemark.trim() } : {}),
    ...(form.referenceNumber.trim()
      ? { referenceNumber: form.referenceNumber.trim() }
      : {}),
    lines,
  };
}

/** The page's line index of each line sent (blank lines are not sent). */
export function sentLines(form: JournalForm): number[] {
  return form.lines
    .map((l, i) => ({ l, i }))
    .filter(({ l }) => l.account.trim() || l.debit.trim() || l.credit.trim())
    .map(({ i }) => i);
}

/**
 * The route's field issues, mapped onto the form's fields: the core says
 * which line and which field ("lines[1].party", "items[0].tax"), in its own
 * words. Lines left blank on the page are not sent, so the route's line
 * index is mapped back to the page's (`sent`: the page index of each line
 * sent, in order).
 */
export function serverIssues(
  details: unknown,
  sent: number[],
  list: 'lines' | 'items' = 'lines',
  message?: string
): FormIssue[] {
  const issues =
    details &&
    typeof details === 'object' &&
    Array.isArray((details as { issues?: unknown }).issues)
      ? (
          details as {
            issues: {
              field?: unknown;
              message?: unknown;
              code?: unknown;
              params?: unknown;
            }[];
          }
        ).issues
      : [];
  const at = new RegExp(`^${list}\\[(\\d+)\\](.*)$`);
  // ui r176 (Product/UX words-r222 3b): a line the page didn't send (one
  // the core added, past what was sent) has no place on the form: '' puts
  // it in the list at the top.
  const map = (field: string) => {
    const m = at.exec(field);
    if (!m) return field;
    return sent[Number(m[1])] !== undefined
      ? `${list}[${sent[Number(m[1])]}]${m[2]}`
      : '';
  };
  // #42 P4 (lead r81): one refusal on a line's own field (a cost centre or
  // project the core refused: `details.field`, its code in
  // `details.reason`), said at that field, in words when the code is known.
  const d = (details ?? {}) as { field?: unknown; reason?: unknown };
  if (!issues.length && typeof d.field === 'string' && d.field) {
    const key = dimensionRefusalKey(d.reason);
    // issue 120 SG4: a Singapore GST code refused on its line, in words.
    const sg = key ? null : sgGstRefusalWords(details);
    return [
      {
        field: map(d.field),
        ...(key ? { key } : sg ? { key: sg.key, params: sg.params } : {}),
        message: String(message ?? ''),
      },
    ];
  }
  return issues.map((x) => ({
    field: map(String(x.field ?? '')) || 'form',
    // Issue 381: the one refusal of a line's account the page can meet.
    ...(x.code === 'LINE_ACCOUNT_STOCK_ITEM'
      ? { key: 'draft.issue.lineAccountStock' }
      : {}),
    message: String(x.message ?? ''),
    ...(typeof x.code === 'string' && x.code ? { code: x.code } : {}),
    ...(x.params && typeof x.params === 'object'
      ? { facts: x.params as Record<string, unknown> }
      : {}),
  }));
}

/* ------------------------------------------------------------------ */
/* Invoices                                                            */
/* ------------------------------------------------------------------ */

export type InvoiceSide = 'sales' | 'purchase';

export interface InvoiceLineForm {
  item: string;
  quantity: string;
  rate: string;
  /** A tax template's name, or '' for no tax. */
  tax: string;
  description: string;
  /** #42 P4 step 3: '' leaves it to the core's default (the item's, else the account's). */
  costCenter?: string;
  /** '' or missing for none. */
  project?: string;
  /**
   * ui r174 (#90, agent r219): a sales line's donor restriction on the US
   * nonprofit pack; '' or missing for none (Without donor restrictions).
   */
  donorRestriction?: string;
  /** Issue 381: a purchase line's fixed asset account; '' for its item's. */
  account?: string;
}

export interface InvoiceForm {
  party: string;
  date: string;
  /**
   * The receivable (sales) or payable (purchase) account; '' for the
   * party's default. A party with no default needs one.
   */
  account: string;
  terms: string;
  /**
   * Issue 238: a purchase bill's supplier's bill number, as typed; '' or
   * missing for none (sent only when set; never on a sale).
   */
  supplierReference?: string;
  items: InvoiceLineForm[];
  /**
   * Issue 242: a Vietnamese bill's VAT invoice, its series and number;
   * both or neither, sent on the purchase side only when given.
   */
  invoiceSeries?: string;
  invoiceNumber?: string;
  /** Issue 253: on the whole invoice, before tax; null or missing for none. */
  discount?: DiscountForm | null;
  /** What a dot or a comma in this document's prices means, once answered. */
  priceMarks?: Marks;
}

/** The tool's own name for the invoice's account field. */
export function accountField(
  side: InvoiceSide
): 'receivableAccount' | 'payableAccount' {
  return side === 'sales' ? 'receivableAccount' : 'payableAccount';
}

const TWO_WAYS = 'draft.issue.amountTwoWays';

export function emptyInvoiceLine(): InvoiceLineForm {
  return {
    item: '',
    quantity: '1',
    rate: '',
    tax: '',
    description: '',
    account: '',
    costCenter: '',
    project: '',
  };
}

/**
 * Issue 238: the purchase form shows the supplier's bill number for a
 * company whose country is known, outside Vietnam, where the e-invoice's
 * series and number name the bill (lead, Q3). Never on a sale.
 */
export function supplierReferenceShown(
  side: InvoiceSide,
  country: string | null | undefined
): boolean {
  return side === 'purchase' && Boolean(country) && !isVietnam(country);
}

export function newInvoiceForm(today: string): InvoiceForm {
  return {
    party: '',
    date: today,
    account: '',
    terms: '',
    supplierReference: '',
    items: [emptyInvoiceLine()],
    invoiceSeries: '',
    invoiceNumber: '',
    discount: null,
  };
}

const used = (l: InvoiceLineForm) =>
  Boolean(l.item.trim() || l.rate.trim() || l.description.trim());

/** The core's quantity: above zero, at most 6 decimals. */
export function quantityIssue(value: string): TypedIssue | null {
  const issue = typedIssue(value, PRICE_DECIMALS);
  if (issue?.key === TWO_WAYS) return issue;
  return /[1-9]/.test(typedValue(value, PRICE_DECIMALS))
    ? null
    : { key: 'draft.issue.quantity' };
}

/** Problems the page can see before saving; empty when it may be sent. */
export function invoiceIssues(form: InvoiceForm, decimals = 2): FormIssue[] {
  const out: FormIssue[] = [];
  if (!form.party.trim())
    out.push({ field: 'party', key: 'draft.issue.party' });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date))
    out.push({ field: 'date', key: 'draft.issue.date' });
  if (!form.items.some(used))
    out.push({ field: 'items', key: 'draft.issue.oneItem' });
  // Issue 242: the series and the number name the VAT invoice together.
  const series = form.invoiceSeries?.trim() ?? '';
  const number = form.invoiceNumber?.trim() ?? '';
  if (series && !number)
    out.push({ field: 'invoiceNumber', key: 'draft.issue.vatInvoicePair' });
  if (number && !series)
    out.push({ field: 'invoiceSeries', key: 'draft.issue.vatInvoicePair' });
  // #42 (lead r84; agent-dev's repeatedLineIssues): lines of one item may
  // differ by cost centre or project, not repeat both; said at the later
  // line, before saving. A centre left blank counts as none here: one that
  // a default makes alike is the core's to say, at that line's centre.
  const firstLine = new Map<string, number>();
  const lineKey = (l: InvoiceLineForm) =>
    [l.item, l.costCenter ?? '', l.project ?? '']
      .map((x) => x.trim())
      .join('\u0000');
  form.items.forEach((l, i) => {
    if (!used(l)) return;
    const at = `items[${i}]`;
    if (!l.item.trim())
      out.push({ field: `${at}.item`, key: 'draft.issue.item' });
    else if (firstLine.has(lineKey(l)))
      out.push({
        field: `${at}.item`,
        key: 'draft.issue.itemTwice',
        params: { n: firstLine.get(lineKey(l))! + 1 },
      });
    else firstLine.set(lineKey(l), i);
    const q = quantityIssue(l.quantity);
    if (q) out.push({ field: `${at}.quantity`, ...q });
    // A unit price may have more places than the currency (up to 6).
    const r = l.rate.trim()
      ? typedIssue(l.rate, priceReading(form.priceMarks))
      : { key: 'draft.issue.rate' };
    if (r)
      out.push({
        field: `${at}.rate`,
        ...(r.key === TWO_WAYS ? { key: 'draft.issue.priceTwoWays' } : r),
      });
  });
  out.push(...discountIssue(form.discount, invoiceSubtotal(form), decimals));
  return out;
}

/** The page index of each invoice line sent. */
export function sentItems(form: InvoiceForm): number[] {
  return form.items
    .map((l, i) => ({ l, i }))
    .filter(({ l }) => used(l))
    .map(({ i }) => i);
}

/**
 * Quantity × rate for each line sent, before tax, exact (units of 10^-12),
 * so the form can show what you typed; the totals that post are the
 * core's.
 */
export function invoiceSubtotal(form: InvoiceForm): string {
  let sum = 0n;
  for (const l of form.items.filter(used)) {
    const q = toUnits(typedValue(l.quantity, PRICE_DECIMALS));
    const r = toUnits(typedValue(l.rate, priceReading(form.priceMarks)));
    if (q === null || r === null) continue;
    sum += (q * r) / 10n ** 12n;
  }
  return unitsToString(sum);
}

/** The body for POST /api/ui/drafts/sales-invoice or purchase-invoice. */
export function invoiceBody(
  form: InvoiceForm,
  side: InvoiceSide,
  draftedBy: string,
  idempotencyKey: string,
  decimals: number
): Record<string, unknown> {
  return {
    draftedBy,
    idempotencyKey,
    party: form.party.trim(),
    date: form.date,
    items: form.items.filter(used).map((l) => ({
      item: l.item.trim(),
      quantity: typedValue(l.quantity, PRICE_DECIMALS),
      rate: typedValue(l.rate, priceReading(form.priceMarks)),
      tax: l.tax.trim() || null,
      ...(l.description.trim() ? { description: l.description.trim() } : {}),
      ...lineDimensions(l),
      // ui r174 (#90): a sales line's donor restriction, only when chosen.
      ...(side === 'sales' && l.donorRestriction?.trim()
        ? { donorRestriction: l.donorRestriction.trim() }
        : {}),
      // Issue 381: a purchase line's own account, only when chosen.
      ...(side === 'purchase' && l.account ? { account: l.account } : {}),
    })),
    ...(form.account.trim()
      ? { [accountField(side)]: form.account.trim() }
      : {}),
    ...(form.terms.trim() ? { terms: form.terms.trim() } : {}),
    // Issue 238: a bill's supplier's bill number, only when given.
    ...(side === 'purchase' && form.supplierReference?.trim()
      ? { supplierReference: form.supplierReference.trim() }
      : {}),
    // Issue 242: only when given (the core normalizes and checks them).
    ...(side === 'purchase' && form.invoiceSeries?.trim()
      ? { invoiceSeries: form.invoiceSeries.trim() }
      : {}),
    ...(side === 'purchase' && form.invoiceNumber?.trim()
      ? { invoiceNumber: form.invoiceNumber.trim() }
      : {}),
    ...discountBody(form.discount, decimals),
  };
}

/**
 * ui r176 (agent r222; Product/UX words-r222, words-r176): a line's refusal
 * in the owner's words, by its code: the words' key and the facts they need.
 * Null for a code without words (COUPON_NOT_KEPT, STOCK_LINE_ONE_LOCATION:
 * the owner can't meet them here) or a fact missing: the agent's message
 * stands. FREE_ITEMS with no rule is the line the core added (said at the
 * top).
 */
const LINE_WORDS: Record<string, [string, string[]]> = {
  PRICING_RULE_DISCOUNTS_OFF: ['draft.lineRefusal.discountsOff', ['rule']],
  PRICING_RULE_COUPON_ONLY: ['draft.lineRefusal.couponOnly', ['rule']],
  PRICING_RULE_OTHER_UNIT: [
    'draft.lineRefusal.otherUnit',
    ['rule', 'unit', 'stockUnit'],
  ],
  // Sweep 12-19 (PUX SG9b S4-3): not the agent's "pass tax: …".
  ITEM_DEFAULT_TAX: ['draft.lineRefusal.itemDefaultTax', ['item', 'tax']],
  // Issue 407: a customer who is exempt from sales tax.
  ITEM_DEFAULT_TAX_EXEMPT: [
    'draft.lineRefusal.itemDefaultTaxExempt',
    ['item', 'tax', 'customer'],
  ],
  // Issue 321: no tax fits: this company pays VAT on revenue.
  ITEM_TAX_ON_REVENUE: ['draft.lineRefusal.itemTaxOnRevenue', ['item', 'tax']],
  ITEM_TAX_ON_REVENUE_GROUP: [
    'draft.lineRefusal.itemTaxOnRevenueGroup',
    ['item', 'tax', 'group'],
  ],
  // Issue 256: the item's default is the other side's.
  ITEM_DEFAULT_TAX_PURCHASE: [
    'draft.lineRefusal.itemDefaultTaxPurchase',
    ['item', 'tax', 'takes'],
  ],
  ITEM_DEFAULT_TAX_SALE: [
    'draft.lineRefusal.itemDefaultTaxSale',
    ['item', 'tax', 'takes'],
  ],
  ITEM_DEFAULT_TAX_PURCHASE_NONE: [
    'draft.lineRefusal.itemDefaultTaxPurchaseNone',
    ['item', 'tax'],
  ],
  ITEM_DEFAULT_TAX_SALE_NONE: [
    'draft.lineRefusal.itemDefaultTaxSaleNone',
    ['item', 'tax'],
  ],
};
export function lineRefusalWords(
  issue: Pick<FormIssue, 'code' | 'facts'>
): { key: string; params: Record<string, string> } | null {
  const f = issue.facts ?? {};
  const fact = (k: string) =>
    typeof f[k] === 'string' || typeof f[k] === 'number' ? String(f[k]) : '';
  let key: string;
  let need: string[];
  if (issue.code === 'PRICING_RULE_FREE_ITEMS')
    [key, need] = fact('rule')
      ? ['draft.lineRefusal.freeItems', ['rule']]
      : ['draft.lineRefusal.freeItemAdded', ['item']];
  else if (issue.code && LINE_WORDS[issue.code])
    [key, need] = LINE_WORDS[issue.code];
  else return null;
  const params: Record<string, string> = {};
  for (const k of need) {
    if (!fact(k)) return null;
    params[k] = fact(k);
  }
  return { key, params };
}

/**
 * ui r176 (Product/UX words-r222 3b): the core-added free line's refusal is
 * said once: not when a line already says FREE_ITEMS with its rule.
 */
export function withLineWords(issues: FormIssue[]): FormIssue[] {
  const ruled = issues.some(
    (i) =>
      i.code === 'PRICING_RULE_FREE_ITEMS' &&
      i.field !== 'form' &&
      typeof i.facts?.rule === 'string' &&
      i.facts.rule
  );
  return issues
    .filter(
      (i) =>
        !(
          ruled &&
          i.code === 'PRICING_RULE_FREE_ITEMS' &&
          !(typeof i.facts?.rule === 'string' && i.facts.rule)
        )
    )
    .map((i) => {
      const w = i.key ? null : lineRefusalWords(i);
      return w ? { ...i, ...w } : i;
    });
}

/**
 * ui r175 (Product/UX r174 S3, verifier-2 r148 S3 1): where focus goes for
 * an issue, in order: the field's own control (a selector list matches in
 * page order, so a wrapper with data-field came before its select), then
 * the place itself, then its line (`items[2]`, `lines[2]`) for an issue on a
 * field the form doesn't show.
 * ui r177 (verifier-2 r150 S3-1 and S4, Product/UX r176 S4): last, the list
 * at the top, for an issue said only there (`form`, the core-added line) or
 * whose place isn't on the page.
 */
export function focusSelectors(field: string): string[] {
  const at = (f: string) => `[data-field="${f.replace(/["\\]/g, '\\$&')}"]`;
  const line = /^(items|lines)\[\d+\]/.exec(field)?.[0];
  return [
    `${at(field)} input, ${at(field)} select, ${at(field)} textarea`,
    at(field),
    ...(line && line !== field ? [at(line)] : []),
    '[data-test="draft-issues"]',
  ];
}

/**
 * ui r177 (verifier-2 r150 S3-1): whether focus can land on an element: a
 * control, a link with an href, or anything given a tabindex. The
 * FieldError span that carries `data-field` can't, so the search goes on to
 * the line.
 */
export function canFocus(el: {
  tagName: string;
  getAttribute(name: string): string | null;
}): boolean {
  const tag = el.tagName.toUpperCase();
  if (['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(tag)) return true;
  if (tag === 'A' && el.getAttribute('href') !== null) return true;
  return el.getAttribute('tabindex') !== null;
}

/** The first element a selector finds, in the order given. */
export function firstFound<T>(
  selectors: string[],
  find: (sel: string) => T | null,
  ok: (el: T) => boolean = () => true
): T | null {
  for (const s of selectors) {
    const el = find(s);
    if (el && ok(el)) return el;
  }
  return null;
}

/** One key per Save, so a retried request never drafts twice. */
export function saveKey(
  now: number,
  random: () => number = Math.random,
  prefix = 'je'
): string {
  return `${prefix}-${now.toString(36)}-${Math.floor(random() * 36 ** 6)
    .toString(36)
    .padStart(6, '0')}`;
}
