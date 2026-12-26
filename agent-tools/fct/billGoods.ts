/**
 * Issue 382: what of a foreign contractor's bill is for goods. Goods are the
 * lines with VAT on imports (33312), which nobody else owes, and those the
 * owner named; the rest are services. Each line counts with its share of what
 * the bill puts on the payable: after its discounts, with the VAT charged.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { IMPORT_VAT_ACCOUNT, isUnderCode } from 'models/baseModels/Tax/taxSide';
import { ModelNameEnum } from 'models/types';
import { taxRowsByLine } from 'reports/vn/vatInvoiceList';
import { parseUnits, Units, ZERO } from '../decimal';
import type { BillParts } from './goodsApart';

const u = (v: unknown): Units => parseUnits(String(v ?? 0)) ?? ZERO;

export interface BillGoods extends BillParts {
  party: string;
  /** In the bill's currency, as `goods` and `total`. */
  currency: string;
  /** The row names of the lines counted as goods. */
  lines: string[];
  /** Of them, those that show it themselves, by VAT on imports. */
  imported: string[];
  /** The items on them. */
  items: string[];
  /** By row name: what each line puts on the payable. */
  shares: Map<string, Units>;
}

interface Line {
  name: string;
  item: string;
  /** What it puts on the payable, with its taxes; below zero on a note. */
  share: Units;
  imported: boolean;
}

/** The lines of a posted purchase invoice or debit note. */
async function linesOf(fyo: Fyo, name: string, returned: boolean) {
  const [found] = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
    fields: ['name', 'submitted', 'cancelled'],
    filters: { name },
  })) as Record<string, unknown>[];
  if (!found?.submitted || found.cancelled) return null;
  const doc = (await fyo.doc.getDoc(
    ModelNameEnum.PurchaseInvoice,
    name
  )) as Invoice;
  if (!!doc.isReturn !== returned) return null;
  const state = await doc.loadTaxBase();
  const taxes = await taxRowsByLine(doc);
  const imports = new Map<string, boolean>();
  const isImport = async (account: string) => {
    if (!imports.has(account))
      imports.set(account, await isUnderCode(fyo, account, IMPORT_VAT_ACCOUNT));
    return imports.get(account)!;
  };
  const lines: Line[] = [];
  let taxed = 0;
  for (const [i, item] of (doc.items ?? []).entries()) {
    const rows = item.tax ? taxes[taxed++] : [];
    let imported = false;
    for (const { details } of rows)
      if (Number(details.rate) < 0 && (await isImport(String(details.account))))
        imported = true;
    lines.push({
      name: String((item as Doc).name),
      item: String(item.item ?? ''),
      // VAT the bill owes itself stands in two rows, which come to nothing.
      share: rows.reduce(
        (n, r) => n + u(r.taxAmount.store),
        u(doc.lineTaxBase(item, state.lines[i]).store)
      ),
      imported,
    });
  }
  return {
    party: String(doc.party),
    currency: String(doc.currency),
    lines,
    total: u((doc.grandTotal as { store: string } | undefined)?.store),
    step: parseUnits(doc.isMultiCurrency ? '0.01' : '1')!,
  };
}

const sum = (all: Line[]) => all.reduce((n, l) => n + l.share, ZERO);

/** A posted bill's goods; null for one that isn't posted, or a debit note. */
export async function billGoods(
  fyo: Fyo,
  bill: string,
  /** The lines the owner named; one that isn't on the bill counts for nothing. */
  named: string[] = []
): Promise<BillGoods | null> {
  const doc = await linesOf(fyo, bill, false);
  if (!doc) return null;
  const { party, currency, lines, total, step } = doc;
  const goods = lines.filter((l) => l.imported || named.includes(l.name));
  const all = sum(lines);
  const part = all > ZERO ? (total * sum(goods)) / all : ZERO;
  return {
    party,
    currency,
    goods: goods.length === lines.length ? total : part - (part % step),
    total,
    step,
    lines: goods.map((l) => l.name),
    imported: goods.filter((l) => l.imported).map((l) => l.name),
    items: [...new Set(goods.map((l) => l.item))],
    shares: new Map(lines.map((l) => [l.name, l.share])),
  };
}

/**
 * What of a debit note is for goods that go back: its lines with VAT on
 * imports, and those of an item that is on the bill as goods. Where the bill
 * has an item as both, it counts as goods here: less of what is paid later is
 * then goods, so rather too much tax than too little.
 */
export async function noteGoods(
  fyo: Fyo,
  note: string,
  bill: BillGoods
): Promise<BillParts | null> {
  const doc = await linesOf(fyo, note, true);
  if (!doc) return null;
  const goods = doc.lines.filter(
    (l) => l.imported || bill.items.includes(l.item)
  );
  const all = sum(doc.lines);
  const total = -doc.total;
  const part = all < ZERO ? (total * sum(goods)) / all : ZERO;
  return {
    goods: goods.length === doc.lines.length ? total : part - (part % doc.step),
    total,
    step: doc.step,
  };
}
