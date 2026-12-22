/**
 * Issue 239 round 3: the `item` dimension of explain_change, and price and
 * volume (spec 05, 4.5 "Items", 4.6).
 *
 * The ledger merges invoice lines, so it has no item. The sources:
 * - income and expense accounts: the posted sales and purchase invoice
 *   lines whose account is in the subject, each at the amount the invoice
 *   posted for it in company currency (getPostedLineAmounts().lines[i],
 *   at the invoice's rate, a foreign invoice's rows rounded per row as
 *   posted: foreignBaseAmounts), with its stock-unit quantity; returns and
 *   credit notes are stored negative, so signed sums work;
 * - the stock account (InventorySettings.stockInHand): every stock ledger
 *   entry, value by item (signed like its quantity: in +, out −);
 * - cost of sales (InventorySettings.costOfGoodsSold): the stock ledger's
 *   Shipment entries, whose value out by item is the shipment's cost of
 *   sales posting (returns come back in, crediting it).
 * What no item line or stock move explains (journal entries, loyalty,
 * round-off, a receipt discount moved off a purchase line, shipments
 * stored with no value) is its own key, `notFromItemLines` or
 * `notFromStockMoves`, so the keys always sum to the change.
 */
import { inBooks } from 'models/baseModels/Invoice/bookRate';
import { Fyo } from 'fyo';
import { foreignBaseAmounts } from 'models/baseModels/Invoice/foreignInvoice';
import type { Money } from 'pesa';
import { abs, parseUnits, SCALE, Units, ZERO } from '../decimal';
import { addDays, moneyToString } from '../money';

const u = (v: unknown): Units => parseUnits(v) ?? ZERO;
/** Money as exact units. */
const unitsOf = (m: Money | undefined): Units =>
  m ? u(moneyToString(m)) : ZERO;
/** A stored float quantity, read through its shortest round-trip string. */
export const quantityUnits = (q: unknown): Units =>
  typeof q === 'number' ? u(String(q)) : u(q ?? 0);

export interface ItemFigure {
  item: string;
  quantity: Units;
  amount: Units;
}

/** Where a subject's items come from (4.5), or null: NO_ITEM_SOURCE. */
export interface ItemSources {
  /** Accounts read through posted invoice lines (remainder notFromItemLines). */
  invoice: string[];
  /** The stock account, read through every stock move. */
  stock: string | null;
  /** Cost of sales, read through Shipment stock moves. */
  shipments: string | null;
}

export function inventoryAccounts(fyo: Fyo) {
  const s = fyo.singles.InventorySettings as
    | { stockInHand?: string; costOfGoodsSold?: string }
    | undefined;
  return {
    stockInHand: s?.stockInHand || null,
    costOfGoodsSold: s?.costOfGoodsSold || null,
  };
}

const INVOICES = [
  ['SalesInvoice', 'SalesInvoiceItem', 1n],
  ['PurchaseInvoice', 'PurchaseInvoiceItem', -1n],
] as const;

/** Whether any invoice line ever posts to one of these accounts. */
async function hasInvoiceLines(fyo: Fyo, accounts: string[]) {
  for (const [, child] of INVOICES)
    for (let i = 0; i < accounts.length; i += 400) {
      const rows = await fyo.db.getAllRaw(child, {
        fields: ['name'],
        filters: { account: ['in', accounts.slice(i, i + 400)] } as never,
        limit: 1,
      });
      if (rows.length) return true;
    }
  return false;
}

/**
 * 4.5's sources for a subject's leaf accounts: on the balance sheet the
 * stock account only; in the P&L, cost of sales through shipments and the
 * other accounts through invoice lines, when any line ever posts to them.
 */
export async function itemSourcesOf(
  fyo: Fyo,
  accounts: string[],
  area: 'pl' | 'bs' | 'step'
): Promise<ItemSources | null> {
  if (area === 'step') return null;
  const { stockInHand, costOfGoodsSold } = inventoryAccounts(fyo);
  if (area === 'bs')
    return stockInHand && accounts.includes(stockInHand)
      ? { invoice: [], stock: stockInHand, shipments: null }
      : null;
  const shipments =
    costOfGoodsSold && accounts.includes(costOfGoodsSold)
      ? costOfGoodsSold
      : null;
  const rest = accounts.filter((a) => a !== shipments);
  const invoice = rest.length && (await hasInvoiceLines(fyo, rest)) ? rest : [];
  return shipments || invoice.length
    ? { invoice, stock: null, shipments }
    : null;
}

export interface ItemRange {
  /** Omitted: from the start of the books (a balance). */
  from?: string;
  to: string;
}

const dateFilter = (r: ItemRange) =>
  r.from ? ['<', addDays(r.to, 1), '>=', r.from] : ['<', addDays(r.to, 1)];

const add = (
  out: Map<string, ItemFigure>,
  item: string,
  quantity: Units,
  amount: Units
) => {
  const was = out.get(item) ?? { item, quantity: ZERO, amount: ZERO };
  was.quantity += quantity;
  was.amount += amount;
  out.set(item, was);
};

/**
 * The posted invoice lines on these accounts in the range, by item, in the
 * subject's direction (credit: a sale counts +, a purchase −; debit: the
 * other way), quantity with the amount's sign. Live invoices only
 * (submitted, not cancelled); with a party, that party's.
 */
async function invoiceItems(
  fyo: Fyo,
  out: Map<string, ItemFigure>,
  accounts: Set<string>,
  range: ItemRange,
  side: 'debit' | 'credit',
  party: string | undefined
): Promise<Units> {
  let total = ZERO;
  for (const [schema, , sale] of INVOICES) {
    const names = (await fyo.db.getAllRaw(schema, {
      fields: ['name'],
      filters: {
        submitted: true,
        cancelled: false,
        date: dateFilter(range),
        ...(party !== undefined ? { party } : {}),
      } as never,
      orderBy: 'name',
      order: 'asc',
    })) as { name: string }[];
    const sign = side === 'credit' ? sale : -sale;
    for (const { name } of names) {
      const doc = (await fyo.doc.getDoc(schema, name)) as unknown as {
        items?: { item?: string; account?: string; quantity?: number }[];
        exchangeRate?: number;
        isMultiCurrency: boolean;
        loadTaxBase(): Promise<unknown>;
        getPostedLineAmounts(): { lines: Money[]; discount: Money };
      };
      const lines = doc.items ?? [];
      if (!lines.some((l) => l.account && accounts.has(l.account))) continue;
      await doc.loadTaxBase();
      const posted = doc.getPostedLineAmounts();
      // As posted: a foreign invoice's rows rounded one by one (#5).
      const fx = doc.isMultiCurrency
        ? foreignBaseAmounts(doc as never).lines
        : null;
      const rate = String(doc.exchangeRate ?? 1);
      for (const [i, line] of lines.entries()) {
        if (!line.account || !accounts.has(line.account)) continue;
        const amount =
          sign *
          (fx ? unitsOf(fx[i]) : unitsOf(inBooks(posted.lines[i], rate)));
        // A line with no item is the remainder's (notFromItemLines).
        if (!line.item) continue;
        total += amount;
        add(out, line.item, sign * quantityUnits(line.quantity), amount);
      }
    }
  }
  return total;
}

/**
 * Stock ledger entries in the range by item: every one (the stock account:
 * value in +, out −) or Shipments' only (cost of sales: value out counts
 * +, a return back in −), turned to the subject's direction.
 */
async function stockItems(
  fyo: Fyo,
  out: Map<string, ItemFigure>,
  range: ItemRange,
  only: 'all' | 'shipments',
  side: 'debit' | 'credit',
  party: string | undefined
): Promise<Units> {
  let shipments: Set<string> | null = null;
  if (party !== undefined)
    shipments = new Set(
      (
        (await fyo.db.getAllRaw('Shipment', {
          fields: ['name'],
          filters: { party } as never,
        })) as { name: string }[]
      ).map((r) => r.name)
    );
  const rows = (await fyo.db.getAllRaw('StockLedgerEntry', {
    fields: ['item', 'quantity', 'value', 'referenceName'],
    filters: {
      date: dateFilter(range),
      ...(only === 'shipments' ? { referenceType: 'Shipment' } : {}),
    } as never,
    orderBy: 'name',
    order: 'asc',
  })) as {
    item: string;
    quantity: unknown;
    value: unknown;
    referenceName: string;
  }[];
  const sign =
    (only === 'shipments' ? -1n : 1n) * (side === 'credit' ? -1n : 1n);
  let total = ZERO;
  for (const r of rows) {
    if (shipments && !shipments.has(r.referenceName)) continue;
    const amount = sign * u(r.value ?? 0);
    total += amount;
    add(out, r.item, sign * quantityUnits(r.quantity), amount);
  }
  return total;
}

export interface ItemRead {
  items: Map<string, ItemFigure>;
  /** What the invoice lines and the stock moves add up to, each. */
  fromLines: Units;
  fromStock: Units;
}

/** Every source of the subject over one range, by item. */
export async function readItems(
  fyo: Fyo,
  sources: ItemSources,
  range: ItemRange,
  side: 'debit' | 'credit',
  party: string | undefined
): Promise<ItemRead> {
  const items = new Map<string, ItemFigure>();
  const fromLines = sources.invoice.length
    ? await invoiceItems(
        fyo,
        items,
        new Set(sources.invoice),
        range,
        side,
        party
      )
    : ZERO;
  let fromStock = ZERO;
  if (sources.stock)
    fromStock += await stockItems(fyo, items, range, 'all', side, party);
  if (sources.shipments)
    fromStock += await stockItems(fyo, items, range, 'shipments', side, party);
  return { items, fromLines, fromStock };
}

/* ------------------------------------------------- price and volume */

export type PvCase = 1 | 2 | 3 | 4;
export interface PriceVolume {
  case: PvCase;
  volume: Units;
  price: Units;
  new: Units;
  gone: Units;
  reason: 'NO_BASE_QUANTITY' | null;
}

/** n ÷ d (both units), rounded half away from zero at `decimals`. */
function divideRounded(n: Units, d: Units, decimals: number): Units {
  // The result in units is n × 10^SCALE ÷ d; at `decimals` that is
  // k = n × 10^decimals ÷ d, rounded, then k × 10^(SCALE − decimals).
  const num = n * 10n ** BigInt(decimals);
  const sign = num < 0n !== d < 0n ? -1n : 1n;
  const a = abs(num);
  const b = abs(d);
  let k = a / b;
  if ((a % b) * 2n >= b) k += 1n;
  return sign * k * 10n ** BigInt(SCALE - decimals);
}

/**
 * 4.6's split of one item's change, the first case that applies:
 * 1. no base quantity but a base amount (a price-only note): all price,
 *    NO_BASE_QUANTITY; 2. nothing in the base: new; 3. nothing now: gone;
 * 4. volume = (Q now − Q base) × A base ÷ Q base, one exact division
 *    rounded at the currency's minor unit (the base price never
 *    materialised), and price = the change − volume, exactly.
 * Volume is valued at the base price, price on the current volume; the
 * joint term sits in price; no separate mix effect.
 */
export function priceVolume(
  current: { quantity: Units; amount: Units },
  base: { quantity: Units; amount: Units },
  decimals: number
): PriceVolume {
  const change = current.amount - base.amount;
  const none = { volume: ZERO, price: ZERO, new: ZERO, gone: ZERO };
  if (base.quantity === ZERO && base.amount !== ZERO)
    return { case: 1, ...none, price: change, reason: 'NO_BASE_QUANTITY' };
  if (base.quantity === ZERO)
    return { case: 2, ...none, new: change, reason: null };
  if (current.quantity === ZERO && current.amount === ZERO)
    return { case: 3, ...none, gone: change, reason: null };
  const volume = divideRounded(
    (current.quantity - base.quantity) * base.amount,
    base.quantity * 10n ** BigInt(SCALE),
    decimals
  );
  return { case: 4, ...none, volume, price: change - volume, reason: null };
}

export const PV_CONVENTION = {
  en: 'Volume is valued at the base price, and price on the current volume; the joint term sits in price, with no separate mix effect.',
  vi: 'Sản lượng tính theo giá kỳ gốc, giá tính trên sản lượng kỳ này; phần chung nằm trong giá, không tách riêng ảnh hưởng cơ cấu.',
};
