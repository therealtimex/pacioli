/**
 * Pacioli (issue 474): VAT that a company can't deduct is part of what goods
 * cost. A goods receipt made from the purchase order brings them in without it,
 * and a bill made from the order adds it to no goods: it stays on goods
 * received, not yet invoiced. One made from the other has it right.
 *
 * `vatOfOrderBills`, on a goods receipt's draft made from an order: the units
 * that posted bills have already, and whose VAT would stay. What it left at
 * Month end: receivedNotBilled.ts `vatLeft`. Read-only.
 *
 * By order line, all bills and all goods receipts count, less what went back:
 * a bill and a goods receipt made from one another take each other's units
 * first, then the oldest bill the others'.
 */
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { roundHalfAwayFromZero } from 'utils/currency';
import { receiptLineAmounts } from './receiptDiscount';
import { decimalsOf } from './valuation';

type Row = Record<string, unknown>;
const { PurchaseInvoice, PurchaseInvoiceItem } = ModelNameEnum;
const { PurchaseReceipt, PurchaseReceiptItem } = ModelNameEnum;
const text = (v: unknown) => String(v ?? '');
const LEAST = 1e-6;

export interface VatOfOrderBill {
  item: string;
  bill: string;
  /** Of the draft's, those that the bill has. */
  units: number;
  /** The VAT that would stay; null for a bill in another currency. */
  amount: Money | null;
  /**
   * How it gets into the cost instead. `receive`: from the bill, which knows
   * what is left of it, as none of its goods are in or only by goods receipts
   * made from it. `rebill`: all that are in came otherwise, so the bill would
   * bring them in twice. `ask`: some of them, but the bill has to stay:
   * Pacioli refuses to cancel it (a goods receipt was made from it, or it has a
   * debit note), or goods went back from a goods receipt linked to it.
   */
  way: 'receive' | 'rebill' | 'ask';
  /** Not posted yet: the same batch posts it. */
  isDraft: boolean;
}

interface Units {
  name: string;
  isDraft: boolean;
  backReference: string;
  /** Less what was taken back. */
  units: number;
  /** What was, by goods return. */
  gone: Map<string, number>;
  /** Debit notes, for a bill; goods returns, for a goods receipt. */
  hasReturns: boolean;
}

/**
 * `batch`: what it posts with this one: its goods receipts before this one, and
 * all of its bills, as one after it leaves its VAT as well.
 */
export async function vatOfOrderBills(
  draft: Doc,
  batch: string[] = []
): Promise<VatOfOrderBill[]> {
  if (
    draft.schemaName !== PurchaseReceipt ||
    draft.submitted ||
    draft.cancelled ||
    draft.returnAgainst ||
    draft.backReference
  )
    return [];
  const wanted = new Map<string, { item: string; units: number }>();
  for (const l of (draft.items ?? []) as Doc[]) {
    const line = text(l.orderItem);
    if (!line) continue;
    const its = wanted.get(line) ?? { item: text(l.item), units: 0 };
    its.units += Number(l.quantity ?? 0);
    wanted.set(line, its);
  }
  if (!wanted.size) return [];
  const { fyo } = draft;
  /** Of an order line, the oldest first, less what was taken back of each. */
  const read = async (
    schemaName: string,
    lineSchema: string,
    orderItems: string[]
  ) => {
    const lines = (await fyo.db.getAllRaw(lineSchema, {
      fields: ['name', 'parent', 'orderItem', 'quantity'],
      filters: { orderItem: ['in', orderItems] },
    })) as Row[];
    const heads = (
      (await fyo.db.getAllRaw(schemaName, {
        fields: [
          ...['name', 'date', 'created', 'backReference', 'returnAgainst'],
          ...['submitted', 'cancelled'],
        ],
        filters: { name: ['in', lines.map((l) => text(l.parent))] },
      })) as Row[]
    )
      .filter(
        (h) =>
          !Number(h.cancelled) &&
          (Number(h.submitted) || batch.includes(text(h.name)))
      )
      .sort(
        (a, b) =>
          text(a.date).localeCompare(text(b.date)) ||
          text(a.created).localeCompare(text(b.created))
      );
    return (line: string): Units[] => {
      const of = (name: unknown) =>
        lines.filter((l) => l.parent === name && l.orderItem === line);
      const sum = (rows: Row[]) =>
        rows.reduce((a, l) => a + Math.abs(Number(l.quantity ?? 0)), 0);
      return heads
        .filter((h) => !h.returnAgainst && of(h.name).length)
        .map((h) => {
          const returns = heads.filter((r) => r.returnAgainst === h.name);
          const gone = new Map(
            returns.map((r) => [text(r.name), sum(of(r.name))])
          );
          return {
            name: text(h.name),
            isDraft: !Number(h.submitted),
            backReference: text(h.backReference),
            units: [...gone.values()].reduce((a, n) => a - n, sum(of(h.name))),
            gone,
            hasReturns: !!returns.length,
          };
        });
    };
  };
  const lines = [...wanted.keys()];
  const first = await read(PurchaseInvoice, PurchaseInvoiceItem, lines);
  const bills = new Set(lines.flatMap((l) => first(l).map((b) => b.name)));
  if (!bills.size) return [];
  // All that these bills have, as another of their goods can be in already.
  const all = new Set(lines);
  for (const l of (await fyo.db.getAllRaw(PurchaseInvoiceItem, {
    fields: ['orderItem'],
    filters: { parent: ['in', [...bills]] },
  })) as Row[])
    if (l.orderItem) all.add(text(l.orderItem));
  const billsOf = await read(PurchaseInvoice, PurchaseInvoiceItem, [...all]);
  const receiptsOf = await read(PurchaseReceipt, PurchaseReceiptItem, [...all]);
  /** Bills with goods in by goods receipts that weren't made from them. */
  const byOthers = new Set<string>();
  /** These aren't cancelled. */
  const stands = new Set<string>();
  const left = new Map<string, Units[]>();
  for (const line of all) {
    const [its, receipts] = [billsOf(line), receiptsOf(line)];
    const take = (bill: Units, receipt: Units, gone = 0) => {
      const n = Math.min(bill.units, receipt.units + gone);
      if (n <= LEAST) return;
      bill.units -= n;
      receipt.units = Math.max(0, receipt.units - n);
      if (receipt.backReference !== bill.name) byOthers.add(bill.name);
    };
    for (const r of receipts) {
      if (!r.hasReturns || r.backReference) continue;
      // What went back can be any bill's, unless its own have all that it had.
      // Also where all went back, and nothing of it is left to take below.
      const own = its.filter((b) => b.backReference === r.name);
      const gone = own.some((b) => b.hasReturns) ? [] : [...r.gone.values()];
      const had = gone.reduce((a, n) => a + n, r.units);
      if (own.reduce((a, b) => a + b.units, 0) < had - LEAST)
        for (const b of its) stands.add(b.name);
    }
    for (const b of its) {
      if (b.hasReturns) stands.add(b.name);
      for (const r of receipts) {
        if (r.backReference === b.name) stands.add(b.name);
        else if (b.backReference !== r.name) continue;
        else if (r.hasReturns) {
          // Nothing can be received from it again, also with all of them gone.
          byOthers.add(b.name);
          stands.add(b.name);
        }
        // The bill put the VAT of all of these on the goods that stayed, if some
        // had gone back before it: the new ones for them need none.
        let gone = 0;
        if (b.backReference === r.name)
          for (const [name, units] of r.gone)
            if (await leftWithoutVat(fyo, b.name, name)) gone += units;
        take(b, r, gone);
      }
    }
    for (const b of its) for (const r of receipts) take(b, r);
    left.set(line, its);
  }
  const out: VatOfOrderBill[] = [];
  for (const [line, { item, units }] of wanted) {
    let rest = units;
    for (const b of left.get(line) ?? []) {
      const n = Math.min(b.units, rest);
      if (n <= LEAST) continue;
      rest -= n;
      const amount = await vatOfUnits(fyo, b, line, n);
      if (amount === undefined) continue;
      out.push({
        ...{ item, bill: b.name, units: n, amount },
        way: !byOthers.has(b.name)
          ? 'receive'
          : stands.has(b.name)
          ? 'ask'
          : 'rebill',
        isDraft: b.isDraft,
      });
    }
  }
  return out;
}

/**
 * Whether goods went back at their goods receipt's price, not at what they cost
 * with the bill that was made from it: by what the return posted.
 */
async function leftWithoutVat(fyo: Doc['fyo'], name: string, back: string) {
  const account = text(
    fyo.singles.InventorySettings?.stockReceivedButNotBilled
  );
  const entries = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'credit'],
    filters: {
      ...{ account, reverted: false },
      ...{ referenceType: PurchaseReceipt, referenceName: back },
    },
  })) as Row[];
  // One that the batch still posts goes back after its bill.
  if (!entries.length) return false;
  const posted = entries.reduce(
    (a, e) => a + Number(e.debit ?? 0) - Number(e.credit ?? 0),
    0
  );
  const bill = (await fyo.doc.getDoc(PurchaseInvoice, name)) as Invoice;
  const costs = new Map<string, number>();
  for (const l of await receiptLineAmounts(bill)) {
    const line = text((bill.items?.[l.index] as Doc | undefined)?.orderItem);
    if (l.quantity)
      costs.set(line, l.posted.abs().float / Math.abs(l.quantity));
  }
  const lines = (await fyo.db.getAllRaw(PurchaseReceiptItem, {
    fields: ['orderItem', 'quantity', 'rate'],
    filters: { parent: back },
  })) as Row[];
  const at = (cost: (l: Row) => number) =>
    lines.reduce((a, l) => a + Math.abs(Number(l.quantity ?? 0)) * cost(l), 0);
  const rate = (l: Row) => Number(l.rate ?? 0);
  const [without, withVat] = [
    at(rate),
    at((l) => costs.get(text(l.orderItem)) ?? rate(l)),
  ];
  return Math.abs(posted - without) < Math.abs(posted - withVat);
}

/** Undefined: no VAT in its cost. */
async function vatOfUnits(
  fyo: Doc['fyo'],
  { name }: Units,
  line: string,
  units: number
): Promise<Money | null | undefined> {
  const bill = (await fyo.doc.getDoc(PurchaseInvoice, name)) as Invoice;
  const rows = (await receiptLineAmounts(bill)).filter(
    (l) => text((bill.items?.[l.index] as Doc | undefined)?.orderItem) === line
  );
  const vat = rows.reduce((a, l) => a.add(l.vat), fyo.pesa(0));
  const all = rows.reduce((a, l) => a + Math.abs(l.quantity), 0);
  if (vat.isZero() || !all) return undefined;
  if ((Number(bill.exchangeRate ?? 1) || 1) !== 1) return null;
  return roundHalfAwayFromZero(vat.mul(units / all), decimalsOf(fyo));
}
