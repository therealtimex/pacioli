/**
 * Task ly1 (Refs #176): what the points a posted sale redeemed were worth
 * when it posted, kept in `SalesInvoice.postedLoyaltyValue`.
 *
 * A sale submitted from this release stores it at its submit
 * (Invoice.keepPostedLoyaltyValue). One posted before is read here, when the
 * server opens the company (server/core.ts), after the discounting it posted
 * with (postedDiscounting.ts), which its totals are read by:
 *
 * 1. **Worked out from its stored totals:** what the sale came to before the
 *    points, less its grand total. The ledger's loyalty row alone doesn't hold
 *    it: where points reduce the tax base (#122: everywhere but Vietnam and
 *    Singapore) that row is the value less the tax taken out of it. The tax
 *    was worked out one of two ways (before or since #122), so there are two
 *    candidates. Where its discounting isn't known, each is worked out with
 *    discounting on and off.
 * 2. **Proven on its ledger:** read with that value, its grand total is the
 *    stored one (so the tax worked out on it is the stored tax), and its
 *    rebuilt posting equals the rows its submit posted on every account, the
 *    loyalty account and Round Off included (a cancel's reversal rows left
 *    out).
 * 3. Exactly one value proven is stored (`ledger`). None (`not-proven`: the
 *    tax template's rates were changed since, say), or more than one
 *    (`ambiguous`): `Unknown`, which reads as before, at the program's point
 *    value today.
 *
 * Under pd1's rules: it only fills an empty value, and changes no set value,
 * no ledger row and no `modified`. It writes in a transaction per batch; a
 * batch whose write fails is rolled back and named, and the next ones are
 * still written. A sale that can't be read is left empty and named
 * (`failed`), and the next open tries it again. A second run writes nothing.
 * A company opened meanwhile by an older build loses the column; this build
 * adds it back, empty, and reads every redemption again.
 */
import type { Fyo } from 'fyo';
import { isPesa } from 'fyo/utils';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { clearPostedReadingCaches, Invoice } from './Invoice';
import {
  dropCachedInstances,
  postedRows,
  rebuiltPosting,
  sameRows,
} from './postedDiscounting';
import { lineTaxBases, TaxBaseLine, unitsMoney } from './taxBase';
import { isVietnamCompany, taxRowKey } from './vietnamInvoice';
import { isSingaporeCompany } from 'regional/sg';
import { getCurrencyMinorUnit } from 'utils/currency';

const SALES_INVOICE = ModelNameEnum.SalesInvoice;

export type PostedLoyaltyReason =
  | 'ledger'
  | 'not-proven'
  | 'ambiguous'
  | 'no-redemption';

export interface PostedLoyaltyReading {
  /** An exact decimal (Money's own text), or `Unknown`. */
  value: string;
  reason: PostedLoyaltyReason;
}

/** What a posted sale's points were worth, proven on its ledger. */
export async function readPostedLoyaltyValue(
  invoice: Invoice
): Promise<PostedLoyaltyReading> {
  if (!invoice.redeemsPoints) {
    return { value: 'Unknown', reason: 'no-redemption' };
  }
  await invoice.loadPostedDiscounting();
  const posted = await postedRows(invoice);
  if (!posted.size) return { value: 'Unknown', reason: 'not-proven' };

  const told = invoice._postedDiscounting;
  const known =
    invoice.keptPostedDiscounting() !== undefined || !invoice.carriesDiscount();
  const proven = new Map<string, Money>();
  const tried = {
    discounting: invoice._postedDiscounting,
    base: invoice._taxBase,
  };
  try {
    for (const on of known ? [told] : [true, false]) {
      invoice._postedDiscounting = on;
      for (const value of await candidates(invoice)) {
        if (proven.has(value.store)) continue;
        if (await provenOn(invoice, value, posted)) {
          proven.set(value.store, value);
          // The two ways can't both prove, on two values: the tax before and
          // after the points would both be the stored tax. Only a different
          // discounting can.
          break;
        }
      }
    }
  } finally {
    invoice._postedDiscounting = tried.discounting;
    invoice._taxBase = tried.base;
    invoice._triedLoyaltyValue = undefined;
  }

  if (proven.size > 1) return { value: 'Unknown', reason: 'ambiguous' };
  for (const value of proven.keys()) return { value, reason: 'ledger' };
  return { value: 'Unknown', reason: 'not-proven' };
}

/**
 * The value its stored totals give, for each way its tax could have been
 * worked out: net + tax − discount, all before the points, less the grand
 * total. Taking tax out of the points doesn't move what is payable, so this
 * holds whether or not it was.
 */
async function candidates(invoice: Invoice): Promise<Money[]> {
  const fyo = invoice.fyo;
  const zero = fyo.pesa(0);
  const storedTax = (invoice.taxes ?? []).reduce(
    (sum, row) => sum.add(row.amount ?? zero),
    zero
  );
  invoice._triedLoyaltyValue = zero;
  const out = new Map<string, Money>();
  const add = (tax: Money) => {
    const value = (invoice.netTotal ?? zero)
      .add(tax)
      .sub(invoice.getCarvedTotalDiscount())
      .sub(invoice.grandTotal ?? zero);
    if (!value.isNegative()) out.set(value.store, value);
  };
  for (const way of ['spread', 'old'] as const) {
    const state = await invoice.computeTaxBase(way);
    invoice._taxBase = state;
    // Points that are a way of paying took no tax out: the stored tax is the
    // tax before them.
    add(
      invoice.pointsArePayment
        ? storedTax
        : await invoice.roundedTaxOn(invoice.basesOf(state))
    );
  }
  return [...out.values()];
}

/** Whether `value` gives its stored tax rows, its total and its ledger. */
async function provenOn(
  invoice: Invoice,
  value: Money,
  posted: Map<string, Money>
): Promise<boolean> {
  const fyo = invoice.fyo;
  const zero = fyo.pesa(0);
  invoice._triedLoyaltyValue = value;
  const state = await invoice.loadTaxBase();

  // Its stored tax, less the tax taken out of the points, gives its total.
  const grand = await invoice.getLPAddedBaseGrandTotal();
  if (!grand.eq(invoice.grandTotal ?? zero)) return false;
  // The posting reads the tax base just worked out, not once more.
  invoice.loadTaxBase = () => Promise.resolve(state);
  try {
    return sameRows(posted, await rebuiltPosting(invoice), new Set(), fyo);
  } finally {
    delete (invoice as { loadTaxBase?: unknown }).loadTaxBase;
  }
}

/**
 * The same working and proof from a sale's raw rows, in whole minor units,
 * for the sales it can settle (a loaded one takes some tens of
 * milliseconds, all of it money arithmetic; this one under one). It gives a
 * value only where every stored figure is met exactly: its tax rows, one way
 * and not the other, and every ledger row by account. Anything else is
 * undefined, and the sale is loaded: another currency, discounting not known,
 * two kinds of row on one account (but for exact discounts), an amount finer
 * than the unit, a tax stated rather than worked out. So where its own
 * rounding of a percentage could differ from the invoice's, it doesn't settle
 * it, never wrongly.
 */
export function quickLoyaltyValue(raw: RawRedemption): string | undefined {
  const { fyo, decimals } = raw;
  if (raw.foreign || raw.isReturn) return undefined;
  const pointsPaid = isVietnamCompany(fyo) || isSingaporeCompany(fyo);
  const vietnam = isVietnamCompany(fyo);
  const units = (v: unknown) => exactUnits(v, decimals);

  const net = units(raw.netTotal);
  const grand = units(raw.grandTotal);
  if (net === undefined || grand === undefined) return undefined;

  // The lines, with their own discounts.
  const discounting = raw.discounting;
  const carries = raw.discount.any || raw.lines.some((l) => l.discount.any);
  if (carries && discounting === undefined) return undefined;
  const on = carries && discounting === true;
  const { afterTax } = raw;
  const scale = 10 ** decimals;
  // Rounded as the invoice does, unless it's too near a half to be sure.
  let unsure = false;
  const rounded = (amount: number) => {
    const off = Math.abs(amount - Math.floor(amount) - 0.5);
    if (off < 1e-4 && off !== 0) unsure = true;
    return BigInt(Math.round(amount));
  };
  const lines: (TaxBaseLine & { full: bigint; own: bigint })[] = [];
  let left = 0;
  for (const l of raw.lines) {
    const full = units(l.amount);
    const rate = l.tax ? raw.rates.get(l.tax) : [];
    if (full === undefined || full < 0n || !rate) return undefined;
    const total = rate.reduce((sum, d) => sum + d.rate, 0);
    const inclusive = afterTax ? 1 + total / 100 : 1;
    const percent = l.discount.set ? 0 : l.discount.percent / 100;
    const own = !on
      ? 0n
      : l.discount.set
      ? rounded(l.discount.amount * l.quantity * scale)
      : rounded(Number(full) * inclusive * percent);
    left += afterTax
      ? Number(full) * inclusive
      : l.discount.set
      ? Number(full) - Number(own)
      : Number(full) * (1 - percent);
    lines.push({
      full,
      own,
      amount: full - (afterTax ? 0n : own),
      afterTaxDiscount: afterTax ? own : 0n,
      rate: total,
    });
  }
  const ofInvoice = !on
    ? 0n
    : raw.discount.set
    ? rounded(raw.discount.amount * scale)
    : rounded((left * raw.discount.percent) / 100);
  if (unsure) return undefined;

  // Each tax row on `bases`, rounded as the invoice rounds it.
  const taxOn = (bases: bigint[]) => {
    const rows = new Map<string, bigint>();
    for (const [i, l] of raw.lines.entries()) {
      for (const d of (l.tax && raw.rates.get(l.tax)) || []) {
        const key = taxRowKey(vietnam, d.account, d.rate);
        rows.set(
          key,
          (rows.get(key) ?? 0n) + bases[i] * BigInt(Math.round(d.rate * 1e6))
        );
      }
    }
    for (const [key, amount] of rows) {
      const half = amount < 0n ? -50_000_000n : 50_000_000n;
      rows.set(key, (amount + half) / 100_000_000n);
    }
    return rows;
  };
  const sum = (rows: Map<string, bigint>) =>
    [...rows.values()].reduce((a, b) => a + b, 0n);
  const same = (a: Map<string, bigint>, b: Map<string, bigint>) =>
    [...new Set([...a.keys(), ...b.keys()])].every(
      (k) => (a.get(k) ?? 0n) === (b.get(k) ?? 0n)
    );
  const stored = new Map<string, bigint>();
  for (const t of raw.taxes) {
    const amount = units(t.amount);
    if (amount === undefined || !t.account) return undefined;
    const key = taxRowKey(vietnam, t.account, t.rate);
    stored.set(key, (stored.get(key) ?? 0n) + amount);
  }

  const spread = (loyalty: bigint) =>
    lineTaxBases({
      lines,
      invoiceDiscountBeforeTax: afterTax ? 0n : ofInvoice,
      invoiceDiscountAfterTax: afterTax ? ofInvoice : 0n,
      loyalty,
    });
  const before = spread(0n);
  const discount = lines.reduce((a, l) => a + l.own, 0n) + ofInvoice;
  const t0 = sum(taxOn(before.map((b) => b.baseBeforeAfterTax)));
  const t1 = sum(taxOn(before.map((b) => b.baseBeforeLoyalty)));
  const value = net + t0 - discount - grand;
  if (value < 0n) return undefined;
  const bases = spread(pointsPaid ? 0n : value).map((b) => b.base);
  const spreadRows = taxOn(bases);
  const oldRows = taxOn(lines.map((l) => l.amount));
  const isSpread = same(spreadRows, stored);
  if (isSpread === same(oldRows, stored) && !same(spreadRows, oldRows)) {
    return undefined;
  }

  let points: bigint;
  let pointsRow: bigint;
  let discountRow: bigint;
  const netted = lines.map((l) => (vietnam && !afterTax ? l.own : 0n));
  if (isSpread) {
    points = value;
    pointsRow = value - (t1 - sum(stored));
    discountRow = discount - (t0 - t1);
    if (vietnam && !afterTax) {
      for (const [i, b] of before.entries()) netted[i] += b.beforeTaxShare;
    }
  } else {
    points = net + sum(stored) - discount - grand;
    pointsRow = points;
    discountRow = discount;
  }
  if (points < 0n) return undefined;
  discountRow -= netted.reduce((a, b) => a + b, 0n);

  // Its ledger, every row: each kind on accounts of its own, so each amount
  // is met. The points may share the discount's (Vietnam's 6421 is both) or
  // Round Off's, where one row holds the sum: then only with a discount that
  // is exact, not a percentage of a total worked out from unrounded lines.
  const exact =
    !on ||
    ((raw.discount.set || !raw.discount.percent) &&
      (!afterTax ||
        raw.lines.every((l) => l.discount.set || !l.discount.percent)));
  const [pointsKind, roundOffKind, discountKind] = exact
    ? ['shared', 'shared', 'shared']
    : ['points', 'round-off', 'discount'];
  const expected = new Map<string, bigint>();
  const kinds = new Map<string, string>();
  const put = (kind: string, account: string | null, amount: bigint) => {
    if (!account) return amount === 0n;
    if ((kinds.get(account) ?? kind) !== kind) return false;
    kinds.set(account, kind);
    expected.set(account, (expected.get(account) ?? 0n) + amount);
    return true;
  };
  let apart =
    put('party', raw.account, grand) &&
    put(pointsKind, raw.pointsAccount, pointsRow) &&
    put(roundOffKind, raw.roundOffAccount, 0n) &&
    put(discountKind, raw.discountAccount, discountRow);
  for (const [i, l] of raw.lines.entries()) {
    apart &&= put('line', l.account, netted[i] - lines[i].full);
  }
  for (const t of raw.taxes) {
    apart &&= put('tax', t.account, -(units(t.amount) as bigint));
  }
  if (!apart) return undefined;
  const posted = new Map<string, bigint>();
  for (const row of raw.ledger) {
    if (row.reverts) continue;
    const debit = units(row.debit ?? 0);
    const credit = units(row.credit ?? 0);
    if (debit === undefined || credit === undefined) return undefined;
    posted.set(row.account, (posted.get(row.account) ?? 0n) + debit - credit);
  }
  if (!posted.size || !same(posted, expected)) return undefined;
  return unitsMoney(fyo, points, decimals).store;
}

/** `v` in whole minor units; undefined where it is finer than one. */
function exactUnits(v: unknown, decimals: number): bigint | undefined {
  const match = /^(-?)(\d+)(?:\.(\d*))?$/.exec(String(v ?? 0));
  if (!match) return undefined;
  const [, sign, whole, rest = ''] = match;
  if (/[^0]/.test(rest.slice(decimals))) return undefined;
  const amount = BigInt(whole + rest.slice(0, decimals).padEnd(decimals, '0'));
  return sign ? -amount : amount;
}

interface RawDiscount {
  set: boolean;
  amount: number;
  percent: number;
  any: boolean;
}

/** A posted sale's stored rows, as the quick proof reads them. */
export interface RawRedemption {
  fyo: Fyo;
  decimals: number;
  foreign: boolean;
  isReturn: boolean;
  /** Undefined: not known. */
  discounting?: boolean;
  afterTax: boolean;
  netTotal: unknown;
  grandTotal: unknown;
  account: string | null;
  discountAccount: string | null;
  pointsAccount: string | null;
  roundOffAccount: string | null;
  discount: RawDiscount;
  lines: {
    account: string | null;
    tax: string | null;
    amount: unknown;
    quantity: number;
    discount: RawDiscount;
  }[];
  taxes: { account: string | null; rate: number; amount: unknown }[];
  ledger: {
    account: string;
    debit: unknown;
    credit: unknown;
    reverts?: unknown;
  }[];
  /** Each template's rows. */
  rates: Map<string, { account: string; rate: number }[]>;
}

/** The stored rows of `names`, in six queries. */
export async function rawRedemptions(
  fyo: Fyo,
  names: string[]
): Promise<Map<string, RawRedemption>> {
  const out = new Map<string, RawRedemption>();
  const company = fyo.singles.SystemSettings?.currency;
  const decimals = getCurrencyMinorUnit(company)?.decimals;
  if (decimals === undefined || !names.length) return out;
  type Row = Record<string, unknown>;
  const read = async (
    schema: string,
    fields: string[],
    filters: Record<string, unknown>,
    orderBy?: string
  ) =>
    (await fyo.db.getAllRaw(schema, {
      fields,
      filters: filters as never,
      ...(orderBy ? { orderBy, order: 'asc' as const } : {}),
    })) as Row[];
  const by = (rows: Row[], key: string) => {
    const map = new Map<string, Row[]>();
    for (const row of rows) {
      const name = row[key] as string;
      const list = map.get(name);
      if (list) list.push(row);
      else map.set(name, [row]);
    }
    return map;
  };
  const text = (v: unknown) => (typeof v === 'string' && v ? v : null);

  const parent = { parent: ['in', names] };
  const lines = by(
    await read(
      `${SALES_INVOICE}Item`,
      [
        'parent',
        'account',
        'tax',
        'amount',
        'quantity',
        'setItemDiscountAmount',
        'itemDiscountAmount',
        'itemDiscountPercent',
      ],
      parent,
      'idx'
    ),
    'parent'
  );
  const taxes = by(
    await read(
      ModelNameEnum.TaxSummary,
      ['parent', 'account', 'rate', 'amount'],
      {
        ...parent,
        parentSchemaName: SALES_INVOICE,
      }
    ),
    'parent'
  );
  const ledger = by(
    await read(
      ModelNameEnum.AccountingLedgerEntry,
      ['referenceName', 'account', 'debit', 'credit', 'reverts'],
      { referenceType: SALES_INVOICE, referenceName: ['in', names] }
    ),
    'referenceName'
  );
  const rates = new Map(
    [
      ...by(
        await read('TaxDetail', ['parent', 'account', 'rate'], {}, 'idx'),
        'parent'
      ),
    ].map(([name, rows]) => [
      name,
      rows.map((r) => ({
        account: r.account as string,
        rate: Number(r.rate ?? 0),
      })),
    ])
  );
  const programs = new Map(
    (
      await read(ModelNameEnum.LoyaltyProgram, ['name', 'expenseAccount'], {})
    ).map((r) => [r.name as string, text(r.expenseAccount)])
  );
  const settings = fyo.singles.AccountingSettings;
  for (const r of await read(
    SALES_INVOICE,
    [
      'name',
      'account',
      'currency',
      'returnAgainst',
      'postedDiscounting',
      'discountAfterTax',
      'setDiscountAmount',
      'discountAmount',
      'discountPercent',
      'netTotal',
      'grandTotal',
      'discountAccount',
      'loyaltyExpenseAccount',
      'loyaltyProgram',
    ],
    { name: ['in', names] }
  )) {
    const name = r.name as string;
    const told = r.postedDiscounting;
    const discountOf = (
      set: unknown,
      amount: unknown,
      percent: unknown
    ): RawDiscount => {
      const d = {
        set: !!set,
        amount: Number(amount ?? 0),
        percent: Number(percent ?? 0),
      };
      return { ...d, any: !!d.amount || !!d.percent };
    };
    out.set(name, {
      fyo,
      decimals,
      foreign: !!text(r.currency) && r.currency !== company,
      isReturn: !!r.returnAgainst,
      discounting: told === 'On' ? true : told === 'Off' ? false : undefined,
      afterTax: !!r.discountAfterTax,
      netTotal: r.netTotal,
      grandTotal: r.grandTotal,
      account: text(r.account),
      discountAccount:
        text(r.discountAccount) ?? text(settings?.discountAccount),
      pointsAccount:
        text(r.loyaltyExpenseAccount) ??
        programs.get(r.loyaltyProgram as string) ??
        null,
      roundOffAccount: text(settings?.roundOffAccount),
      discount: discountOf(
        r.setDiscountAmount,
        r.discountAmount,
        r.discountPercent
      ),
      lines: (lines.get(name) ?? []).map((l) => ({
        account: text(l.account),
        tax: text(l.tax),
        amount: l.amount,
        quantity: Number(l.quantity ?? 0),
        discount: discountOf(
          l.setItemDiscountAmount,
          l.itemDiscountAmount,
          l.itemDiscountPercent
        ),
      })),
      taxes: (taxes.get(name) ?? []).map((t) => ({
        account: text(t.account),
        rate: Number(t.rate ?? 0),
        amount: t.amount,
      })),
      ledger: (ledger.get(name) ?? []) as unknown as RawRedemption['ledger'],
      rates,
    });
  }
  return out;
}

/**
 * Task lp1 (Refs #178): a till sale rung up before its points' value was kept
 * (Invoice.waitingTillValue), still waiting for its session when the company
 * opens, gets it from its own saved figures. It then posts at what was paid,
 * and what a batch of its session already signed stays as it was.
 *
 * Proven: worked out again with that value, the sale gives its saved net, each
 * of its saved tax rows and its saved total, and the session's payments for it
 * come to that total. A tax rate or a price changed since fails one of them.
 * One value above zero, or none.
 *
 * Never for a sale with a discount: its net leaves the discount out, and its
 * tax needn't tell (no tax on that line; or the US and India, where tax is
 * worked out on what is payable, whatever took the rest off), so a discount
 * changed or switched off since would pass for a change in its points' value.
 *
 * Known limit: only a discount the sale has now is seen. One removed since,
 * which takes an edit of the line in the company file itself (a save works
 * the total out again, and it no longer matches what was paid), leaves no
 * trace on the sale, and what it took off is stored as the points' value.
 *
 * Where nothing is proven nothing is written, and the session's close refuses
 * the sale if its total has changed (tillWrites.ts).
 */
export async function keepWaitingTillValues(
  fyo: Fyo
): Promise<{ kept: { name: string; value: string }[]; unproven: string[] }> {
  const rows = (await fyo.db.getAllRaw(SALES_INVOICE, {
    fields: ['name', 'tillSession', 'netTotal', 'grandTotal', 'returnAgainst'],
    filters: {
      submitted: false,
      cancelled: false,
      redeemLoyaltyPoints: true,
      postedLoyaltyValue: null,
    },
    orderBy: 'name',
    order: 'asc',
  })) as unknown as WaitingSale[];
  const kept: { name: string; value: string }[] = [];
  const unproven: string[] = [];
  for (const row of rows) {
    // Issue 201: a return's is its sale's share, never read from its figures.
    if (!row.tillSession || row.returnAgainst) continue;
    let value: string | undefined;
    try {
      value = await provenWaitingValue(fyo, row);
    } catch {
      // One that can't be worked out isn't proven; the others still are.
    }
    if (value) kept.push({ name: row.name, value });
    else unproven.push(row.name);
  }
  if (kept.length)
    await withDbTransaction(fyo, async () => {
      for (const { name, value } of kept)
        await fyo.db.update(SALES_INVOICE, { name, postedLoyaltyValue: value });
    });
  for (const { name } of kept) fyo.doc.removeFromCache(SALES_INVOICE, name);
  return { kept, unproven };
}

interface WaitingSale {
  name: string;
  returnAgainst?: string | null;
  tillSession: string;
  netTotal: string;
  grandTotal: string;
}

async function provenWaitingValue(
  fyo: Fyo,
  row: WaitingSale
): Promise<string | undefined> {
  const fresh = async () =>
    (await fyo.doc.getDoc(SALES_INVOICE, row.name, {
      skipDocumentCache: true,
    })) as Invoice;
  const taxRows = (
    rows: { account?: unknown; rate?: unknown; amount?: unknown }[]
  ) =>
    rows
      .map((t) =>
        [
          t.account,
          Number(t.rate),
          (isPesa(t.amount) ? t.amount : fyo.pesa(String(t.amount ?? 0))).store,
        ].join('|')
      )
      .sort()
      .join('\n');

  const sale = await fresh();
  if (!sale.redeemsPoints || sale.carriesDiscount()) return undefined;
  const total = fyo.pesa(row.grandTotal);
  if (!(await paidInSession(fyo, row)).eq(total)) return undefined;
  const taxes = taxRows(
    (await fyo.db.getAllRaw(ModelNameEnum.TaxSummary, {
      fields: ['account', 'rate', 'amount'],
      filters: { parent: row.name, parentSchemaName: SALES_INVOICE },
    })) as Record<string, unknown>[]
  );

  const proven = new Set<string>();
  for (const value of await candidates(sale)) {
    if (!value.isPositive()) continue;
    const again = await fresh();
    again._triedLoyaltyValue = value;
    await again.runFormulas();
    if (
      again.grandTotal?.eq(total) &&
      again.netTotal?.eq(fyo.pesa(row.netTotal)) &&
      taxRows((again.taxes ?? []) as Record<string, unknown>[]) === taxes
    )
      proven.add(value.store);
  }
  return proven.size === 1 ? [...proven][0] : undefined;
}

/** What its session's payments put against a waiting sale. */
async function paidInSession(fyo: Fyo, row: WaitingSale): Promise<Money> {
  const payments = (await fyo.db.getAllRaw(ModelNameEnum.Payment, {
    fields: ['name'],
    filters: { tillSession: row.tillSession, cancelled: false },
  })) as { name: string }[];
  const parts = payments.length
    ? ((await fyo.db.getAllRaw(ModelNameEnum.PaymentFor, {
        fields: ['amount'],
        filters: {
          parent: ['in', payments.map((p) => p.name)],
          referenceName: row.name,
        },
      })) as { amount: unknown }[])
    : [];
  return parts.reduce(
    (sum, p) => sum.add(fyo.pesa((p.amount as string) ?? 0)),
    fyo.pesa(0)
  );
}

export interface PostedLoyaltyBackfill {
  dryRun: boolean;
  /** Posted redemptions found with no value. */
  empty: number;
  /** Values written (or, in a dry run, that would be). */
  written: number;
  /** By reason. */
  counts: Record<string, number>;
  /** Stored as `Unknown`, with why: read at today's point value. */
  unknown: { name: string; reason: PostedLoyaltyReason }[];
  /** Left empty: it could not be read (the next open tries again). */
  failed: { name: string; error: string }[];
  ms: number;
}

/**
 * Reads and stores the value of every posted redemption that has none. With
 * `dryRun`, writes nothing and returns the same counts.
 */
export async function backfillPostedLoyaltyValues(
  fyo: Fyo,
  options: { dryRun?: boolean; batchSize?: number } = {}
): Promise<PostedLoyaltyBackfill> {
  const started = Date.now();
  const dryRun = !!options.dryRun;
  const batchSize = Math.max(1, options.batchSize ?? 200);
  const result: PostedLoyaltyBackfill = {
    dryRun,
    empty: 0,
    written: 0,
    counts: {},
    unknown: [],
    failed: [],
    ms: 0,
  };
  const message = (error: unknown) =>
    error instanceof Error ? error.message : String(error);

  const stored = (await fyo.db.getAllRaw(SALES_INVOICE, {
    fields: ['name', 'loyaltyPoints', 'loyaltyProgram', 'returnAgainst'],
    filters: {
      submitted: true,
      redeemLoyaltyPoints: true,
      postedLoyaltyValue: null,
    },
    orderBy: 'name',
    order: 'asc',
  })) as {
    name: string;
    loyaltyPoints: unknown;
    loyaltyProgram: unknown;
    returnAgainst: unknown;
  }[];
  // Issue 201: a return posted elsewhere (Frappe Books) stays unknown: its
  // points weren't given back as Pacioli does.
  const found = stored.filter((r) => !r.returnAgainst);
  const names = found.map((r) => r.name);
  /** Those that redeemed some (Invoice.redeemsPoints). */
  const points = new Set(
    found
      .filter((r) => Number(r.loyaltyPoints) > 0 && r.loyaltyProgram)
      .map((r) => r.name)
  );
  result.empty = names.length;

  for (let i = 0; i < names.length; i += batchSize) {
    const batch: (PostedLoyaltyReading & { name: string })[] = [];
    const slice = names.slice(i, i + batchSize);
    let raw = new Map<string, RawRedemption>();
    try {
      raw = await rawRedemptions(fyo, slice);
    } catch {
      // Each is loaded instead.
    }
    for (const name of slice) {
      try {
        const rows = raw.get(name);
        const quick =
          rows && points.has(name) ? quickLoyaltyValue(rows) : undefined;
        if (quick !== undefined) {
          batch.push({ name, value: quick, reason: 'ledger' });
          continue;
        }
        // Loaded fresh, not put in the document cache.
        const invoice = fyo.doc.getNewDoc(
          SALES_INVOICE,
          { name },
          false
        ) as Invoice;
        await invoice.load();
        batch.push({ name, ...(await readPostedLoyaltyValue(invoice)) });
      } catch (error) {
        result.failed.push({ name, error: message(error) });
      }
    }
    if (!dryRun && batch.length) {
      try {
        await withDbTransaction(fyo, async () => {
          for (const { name, value } of batch) {
            await fyo.db.update(SALES_INVOICE, {
              name,
              postedLoyaltyValue: value,
            });
          }
        });
      } catch (error) {
        // Rolled back whole: the next open reads it again.
        for (const { name } of batch) {
          result.failed.push({ name, error: message(error) });
        }
        continue;
      }
    }
    for (const { name, value, reason } of batch) {
      result.counts[reason] = (result.counts[reason] ?? 0) + 1;
      if (value === 'Unknown' && reason !== 'no-redemption') {
        result.unknown.push({ name, reason });
      }
    }
    result.written += batch.length;
  }

  if (!dryRun && result.written) {
    clearPostedReadingCaches();
    dropCachedInstances(fyo);
  }
  result.ms = Date.now() - started;
  return result;
}
