/**
 * Issue 237 round 2: PRICE_CREEP (spec 04 §4.8). Read-only.
 *
 * - Population: posted, not cancelled purchase invoice lines with an item,
 *   dated in the period, not returns. Lines on the generic item the VN
 *   imports book ("Hàng hóa, dịch vụ mua vào") are counted under
 *   cannotCheck: their price per item can't be known.
 * - Net unit price: the line's discounted amount before tax ÷ its quantity
 *   (stored in stock units), exactly, as the model's
 *   getDiscountedTotalBeforeTaxation computes it from the stored rate and
 *   discount (a per-unit amount, or a percent). The rate is in the bill's
 *   currency (PLAN-237 §1, pinned by a CAD test), so each (supplier, item,
 *   currency) is its own series.
 * - History: that supplier's earlier invoices for the item and currency in
 *   the 365 days before, by date then name, each at its weighted price
 *   (Σ amounts ÷ Σ quantities of its lines for the item).
 * - JUMP: price > the median of the previous up to 3 prices × 1.10. DRIFT:
 *   price > the oldest price in the history, when it is at least 180 days
 *   earlier, × 1.15. Each with its rise (one decimal, half away from zero)
 *   and impact, (price − baseline) × quantity, in the line's currency.
 * - Resolved when the invoice is cancelled.
 *
 * A draft bill (a draft tool's answer, an approval view) is read as if
 * posted on its date, against the posted history.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { formatUnits, parseUnits, WHOLE, ZERO } from '../decimal';
import { CannotCheck, Finding, dayGap, fingerprintOf } from './duplicates';
import { addDays } from './journal';

export const PRICE_CREEP = 'PRICE_CREEP';
export const PRICE_SETTINGS = {
  jumpPercent: 10,
  jumpOf: 3,
  driftPercent: 15,
  driftMinDays: 180,
  lookbackDays: 365,
} as const;
/** The item the VN list, XML and claim imports book every line on. */
export const GENERIC_ITEM = 'Hàng hóa, dịch vụ mua vào';

const PI = ModelNameEnum.PurchaseInvoice;
const str = (v: unknown) => (v === null || v === undefined ? '' : String(v));
const day = (v: unknown) =>
  v instanceof Date ? v.toISOString().slice(0, 10) : str(v).slice(0, 10);

// ---------------------------------------------------------- fractions
/** An exact non-negative rational n/d (d > 0). */
export interface Frac {
  n: bigint;
  d: bigint;
}
const gcd = (a: bigint, b: bigint): bigint => {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b) [a, b] = [b, a % b];
  return a || 1n;
};
const F = (n: bigint, d: bigint = 1n): Frac => {
  if (d < 0n) [n, d] = [-n, -d];
  const g = gcd(n, d);
  return { n: n / g, d: d / g };
};
const fromUnits = (v: unknown) => F(parseUnits(v) ?? ZERO, WHOLE);
const add = (a: Frac, b: Frac) => F(a.n * b.d + b.n * a.d, a.d * b.d);
const sub = (a: Frac, b: Frac) => F(a.n * b.d - b.n * a.d, a.d * b.d);
const mul = (a: Frac, b: Frac) => F(a.n * b.n, a.d * b.d);
const div = (a: Frac, b: Frac) => F(a.n * b.d, a.d * b.n);
const cmp = (a: Frac, b: Frac) => {
  const x = a.n * b.d - b.n * a.d;
  return x > 0n ? 1 : x < 0n ? -1 : 0;
};
const isZero = (a: Frac) => a.n === 0n;

/** n/d rounded half away from zero to an integer. */
function roundDiv(n: bigint, d: bigint): bigint {
  if (d < 0n) [n, d] = [-n, -d];
  const neg = n < 0n;
  const a = neg ? -n : n;
  const q = (2n * a + d) / (2n * d);
  return neg ? -q : q;
}

/** A fraction as a decimal string, `places` decimals, half away from zero. */
export function fracString(a: Frac, places: number): string {
  const scaled = roundDiv(a.n * 10n ** BigInt(places), a.d);
  return formatUnits(scaled * (WHOLE / 10n ** BigInt(places)), places);
}

/** A price for people and the fingerprint: up to 4 decimals, at least 2. */
const priceString = (a: Frac) =>
  formatUnits(roundDiv(a.n * 10_000n, a.d) * (WHOLE / 10_000n));

/**
 * The line's discounted amount before tax, as the model computes it
 * (InvoiceItem getDiscountedTotalBeforeTaxation), from the stored fields.
 */
export function discountedBeforeTax(line: {
  rate: unknown;
  quantity: unknown;
  setItemDiscountAmount?: unknown;
  itemDiscountAmount?: unknown;
  itemDiscountPercent?: unknown;
}): Frac {
  const rate = fromUnits(line.rate);
  const quantity = fromUnits(line.quantity);
  if (Number(line.setItemDiscountAmount))
    return mul(sub(rate, fromUnits(line.itemDiscountAmount)), quantity);
  const pct = fromUnits(line.itemDiscountPercent);
  const amount = mul(rate, quantity);
  if (cmp(pct, F(0n)) > 0) return sub(amount, div(mul(amount, pct), F(100n)));
  return amount;
}

interface Line {
  name: string;
  invoice: string;
  item: string;
  amount: Frac;
  quantity: Frac;
}

interface Invoice {
  name: string;
  party: string;
  date: string;
  currency: string;
  submitted: boolean;
  cancelled: boolean;
  invoiceDiscount: boolean;
}

async function loadInvoices(
  fyo: Fyo,
  filters: Record<string, unknown>
): Promise<Invoice[]> {
  const fields = [
    'name',
    'party',
    'date',
    'currency',
    'submitted',
    'cancelled',
    'returnAgainst',
    'setDiscountAmount',
    'discountAmount',
    'discountPercent',
  ];
  const rows = (await fyo.db.getAllRaw(PI, {
    fields,
    filters: filters as never,
    orderBy: 'name',
    order: 'asc',
  })) as Record<string, unknown>[];
  const company = str(fyo.singles.SystemSettings?.currency);
  return rows
    .filter((r) => !str(r.returnAgainst))
    .map((r) => ({
      name: str(r.name),
      party: str(r.party),
      date: day(r.date),
      currency: str(r.currency) || company,
      submitted: !!Number(r.submitted),
      cancelled: !!Number(r.cancelled),
      invoiceDiscount: Number(r.setDiscountAmount)
        ? (parseUnits(r.discountAmount) ?? ZERO) !== ZERO
        : (parseUnits(r.discountPercent) ?? ZERO) !== ZERO,
    }));
}

async function loadLines(fyo: Fyo, invoices: string[]): Promise<Line[]> {
  const out: Line[] = [];
  const names = [...new Set(invoices)];
  for (let i = 0; i < names.length; i += 500)
    for (const r of (await fyo.db.getAllRaw('PurchaseInvoiceItem', {
      fields: [
        'name',
        'parent',
        'item',
        'rate',
        'quantity',
        'setItemDiscountAmount',
        'itemDiscountAmount',
        'itemDiscountPercent',
      ],
      filters: { parent: ['in', names.slice(i, i + 500)] } as never,
    })) as Record<string, unknown>[])
      if (str(r.item))
        out.push({
          name: str(r.name),
          invoice: str(r.parent),
          item: str(r.item),
          amount: discountedBeforeTax(
            r as Parameters<typeof discountedBeforeTax>[0]
          ),
          quantity: fromUnits(r.quantity),
        });
  return out;
}

interface Point {
  invoice: string;
  date: string;
  price: Frac;
}

/** The series key: one supplier, item and currency. */
const seriesKey = (inv: Invoice, item: string) =>
  `${inv.party}\u0000${item}\u0000${inv.currency}`;

/** Each posted, live invoice's weighted price per series, sorted. */
function seriesOf(invoices: Invoice[], lines: Line[]): Map<string, Point[]> {
  const byName = new Map(invoices.map((i) => [i.name, i]));
  const sums = new Map<string, { inv: Invoice; amount: Frac; qty: Frac }>();
  for (const l of lines) {
    const inv = byName.get(l.invoice);
    if (!inv || !inv.submitted || inv.cancelled || l.item === GENERIC_ITEM)
      continue;
    const k = `${seriesKey(inv, l.item)}\u0000${inv.name}`;
    const was = sums.get(k) ?? { inv, amount: F(0n), qty: F(0n) };
    sums.set(k, {
      inv,
      amount: add(was.amount, l.amount),
      qty: add(was.qty, l.quantity),
    });
  }
  const out = new Map<string, Point[]>();
  for (const [k, s] of sums) {
    if (isZero(s.qty)) continue;
    const key = k.slice(0, k.lastIndexOf('\u0000'));
    out.set(key, [
      ...(out.get(key) ?? []),
      { invoice: s.inv.name, date: s.inv.date, price: div(s.amount, s.qty) },
    ]);
  }
  for (const v of out.values())
    v.sort((a, b) =>
      a.date !== b.date
        ? a.date.localeCompare(b.date)
        : a.invoice.localeCompare(b.invoice)
    );
  return out;
}

function median(xs: Frac[]): Frac {
  const s = [...xs].sort(cmp);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : div(add(s[m - 1], s[m]), F(2n));
}

/** The rise as a percent with one decimal: (price ÷ base − 1) × 100. */
const riseOf = (price: Frac, base: Frac) =>
  fracString(mul(sub(div(price, base), F(1n)), F(100n)), 1);

interface Judged {
  inv: Invoice;
  line: Line;
  price: Frac;
  reasons: Record<string, unknown>[];
  compared: string[];
}

function judgeLine(inv: Invoice, line: Line, history: Point[]): Judged | null {
  if (isZero(line.quantity)) return null;
  const price = div(line.amount, line.quantity);
  const lo = addDays(inv.date, -PRICE_SETTINGS.lookbackDays);
  const before = history.filter(
    (p) =>
      p.invoice !== inv.name &&
      p.date >= lo &&
      (p.date < inv.date || (p.date === inv.date && p.invoice < inv.name))
  );
  if (!before.length) return null;
  const reasons: Record<string, unknown>[] = [];
  const compared: string[] = [];
  const impact = (base: Frac) =>
    fracString(mul(sub(price, base), line.quantity), 2);
  const last = before.slice(-PRICE_SETTINGS.jumpOf);
  const baseline = median(last.map((p) => p.price));
  compared.push(...last.map((p) => priceString(p.price)));
  if (
    cmp(
      price,
      mul(baseline, F(100n + BigInt(PRICE_SETTINGS.jumpPercent), 100n))
    ) > 0
  )
    reasons.push({
      reason: 'JUMP',
      baseline: priceString(baseline),
      previous: last.map((p) => ({
        invoice: p.invoice,
        date: p.date,
        price: priceString(p.price),
      })),
      risePercent: riseOf(price, baseline),
      impact: impact(baseline),
    });
  const oldest = before[0];
  if (dayGap(oldest.date, inv.date) >= PRICE_SETTINGS.driftMinDays) {
    compared.push(priceString(oldest.price));
    if (
      cmp(
        price,
        mul(oldest.price, F(100n + BigInt(PRICE_SETTINGS.driftPercent), 100n))
      ) > 0
    )
      reasons.push({
        reason: 'DRIFT',
        baseline: priceString(oldest.price),
        since: { invoice: oldest.invoice, date: oldest.date },
        days: dayGap(oldest.date, inv.date),
        risePercent: riseOf(price, oldest.price),
        impact: impact(oldest.price),
      });
  }
  return reasons.length ? { inv, line, price, reasons, compared } : null;
}

function findingOf(j: Judged): Finding {
  const price = priceString(j.price);
  return {
    rule: PRICE_CREEP,
    fingerprint: fingerprintOf(
      PRICE_CREEP,
      [j.inv.name],
      [j.inv.party, j.line.item, j.inv.currency, j.line.name, price, j.compared]
    ),
    status: j.inv.cancelled ? 'resolved' : 'open',
    subject: [
      {
        schemaName: PI,
        name: j.inv.name,
        party: j.inv.party,
        date: j.inv.date,
        currency: j.inv.currency,
        amount: fracString(j.line.amount, 2),
        state: !j.inv.submitted
          ? 'draft'
          : j.inv.cancelled
          ? 'cancelled'
          : 'posted',
      },
    ],
    facts: {
      party: j.inv.party,
      item: j.line.item,
      currency: j.inv.currency,
      line: j.line.name,
      quantity: fracString(j.line.quantity, 2),
      price,
      reasons: j.reasons,
      ...(j.inv.invoiceDiscount ? { invoiceDiscountNotSpread: true } : {}),
    },
    ...(j.inv.cancelled
      ? { resolvedBy: [{ schemaName: PI, name: j.inv.name }] }
      : {}),
  };
}

export interface PriceRead {
  findings: Finding[];
  examined: number;
  cannotCheck: CannotCheck[];
}

/** The period's PRICE_CREEP findings (§4.8). */
export async function pricesForPeriod(
  fyo: Fyo,
  from: string,
  to: string
): Promise<PriceRead> {
  const invoices = await loadInvoices(fyo, {
    date: ['>=', addDays(from, -PRICE_SETTINGS.lookbackDays)],
    submitted: true,
  });
  const inRange = invoices.filter((i) => i.date <= to);
  const lines = await loadLines(
    fyo,
    inRange.map((i) => i.name)
  );
  const series = seriesOf(inRange, lines);
  const byName = new Map(inRange.map((i) => [i.name, i]));
  const findings: Finding[] = [];
  let examined = 0;
  let generic = 0;
  for (const l of lines) {
    const inv = byName.get(l.invoice)!;
    if (inv.date < from) continue;
    if (l.item === GENERIC_ITEM) {
      if (!inv.cancelled) generic++;
      continue;
    }
    if (!inv.cancelled) examined++;
    const j = judgeLine(inv, l, series.get(seriesKey(inv, l.item)) ?? []);
    if (j) findings.push(findingOf(j));
  }
  return {
    findings: findings.sort(
      (a, b) =>
        a.subject[0].date.localeCompare(b.subject[0].date) ||
        a.subject[0].name.localeCompare(b.subject[0].name) ||
        str(a.facts.line).localeCompare(str(b.facts.line))
    ),
    examined,
    cannotCheck: generic ? [{ reason: 'genericItem', count: generic }] : [],
  };
}

/**
 * One purchase invoice's open price findings: a posted one as the period
 * read gives them; a draft as if posted on its date.
 */
export async function openPriceFindingsFor(
  fyo: Fyo,
  name: string
): Promise<Finding[]> {
  const [inv] = await loadInvoices(fyo, { name });
  if (!inv || inv.cancelled) return [];
  if (inv.submitted)
    return (await pricesForPeriod(fyo, inv.date, inv.date)).findings.filter(
      (f) => f.status === 'open' && f.subject[0].name === name
    );
  const history = await loadInvoices(fyo, {
    party: inv.party,
    date: ['>=', addDays(inv.date, -PRICE_SETTINGS.lookbackDays)],
    submitted: true,
  });
  const past = history.filter((h) => h.date <= inv.date);
  const series = seriesOf(
    past,
    await loadLines(
      fyo,
      past.map((h) => h.name)
    )
  );
  const out: Finding[] = [];
  for (const l of await loadLines(fyo, [name])) {
    if (l.item === GENERIC_ITEM) continue;
    const j = judgeLine(inv, l, series.get(seriesKey(inv, l.item)) ?? []);
    if (j) out.push(findingOf(j));
  }
  return out;
}
