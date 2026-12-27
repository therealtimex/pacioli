/**
 * Issue 379: goods that a receipt has at several prices, by those prices: what
 * debit notes took off their bill, and what can go back without one.
 */
import type { Fyo } from 'fyo';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { ModelNameEnum } from 'models/types';
import type { GoodsBack, Raw } from './goodsBack';
import { goodsKey, openForNotes, pricesOf, q, rateOf, str } from './goodsBack';
import { lineOf } from './linePrices';
import { receivedNotBilledAccount } from './receiptDiscount';

export type Units = {
  item: string;
  batch: string;
  rate: unknown;
  units: number;
};

const sum = (its: Units[]) => q(its.reduce((a, l) => a + l.units, 0));

/** Units by the price they came in at; those at none of its prices left out. */
function byPrice(fyo: Fyo, now: GoodsBack, key: string, its: Units[]) {
  const mine = now.lines.filter((l) => goodsKey(l) === key);
  const prices = { each: mine.map(rateOf), units: mine.map((l) => l.units) };
  const out = new Map<number, number>();
  for (const l of its.filter((x) => goodsKey(x) === key)) {
    const line = lineOf(fyo, prices, rateOf(l));
    if (line === undefined) continue;
    const price = prices.each[line];
    out.set(price, q((out.get(price) ?? 0) + l.units));
  }
  return out;
}

/** The same; null when some are at none of its prices, or it has only one. */
export function atPricesOf(
  fyo: Fyo,
  now: GoodsBack,
  key: string,
  its: Units[]
): Map<number, number> | null {
  if (pricesOf(now.lines, key).length < 2) return null;
  const at = byPrice(fyo, now, key, its);
  const all = sum(its.filter((l) => goodsKey(l) === key));
  return q([...at.values()].reduce((a, n) => a + n, 0)) === all ? at : null;
}

/** The lines of these invoices, their rates in the company's currency. */
export async function linesOf(
  fyo: Fyo,
  invoices: Map<string, Units[]>,
  schemaName: string = ModelNameEnum.PurchaseInvoice
): Promise<Units[]> {
  if (!invoices.size) return [];
  const heads = (await fyo.db.getAllRaw(schemaName, {
    fields: ['name', 'exchangeRate'],
    filters: { name: ['in', [...invoices.keys()]] },
  })) as Raw[];
  return heads.flatMap((h) =>
    invoices.get(str(h.name))!.map((l) => ({
      ...l,
      rate: rateOf(l) * (Number(h.exchangeRate) || 1),
    }))
  );
}

/**
 * Of some goods, by the price they came in at: what debit notes took off their
 * bill and that hasn't gone back, and what can go back without one.
 */
export async function waitForNotes(
  fyo: Fyo,
  now: GoodsBack,
  key: string,
  isIn: (r: GoodsBack['returns'][number]) => boolean = () => true
): Promise<{ price: number; waits: number; left: number }[]> {
  const at = (its: Units[]) => byPrice(fyo, now, key, its);
  const back = (isFor: boolean) =>
    at(
      now.returns
        .filter((r) => isIn(r) && !!r.note === isFor)
        .flatMap((r) => r.lines)
    );
  const came = at(now.lines);
  const onBills = at(await linesOf(fyo, now.billLines));
  const noted = at(await linesOf(fyo, now.noteLines));
  const [forNotes, others] = [back(true), back(false)];
  return [...came].map(([price, units]) => {
    const n = {
      came: units,
      onBills: onBills.get(price) ?? 0,
      noted: noted.get(price) ?? 0,
      forNotes: forNotes.get(price) ?? 0,
      others: others.get(price) ?? 0,
    };
    const waits = openForNotes(n);
    const billed = Math.max(0, n.onBills - n.noted);
    const back = n.forNotes + n.others;
    return {
      price,
      waits,
      left: Math.max(0, q(units - back - billed - waits)),
    };
  });
}

const accountsOf = (fyo: Fyo) => ({
  open: receivedNotBilledAccount(fyo) ?? 'goods received, not billed',
  cost: isVietnamCompany(fyo) ? '632' : 'cost of goods sold',
});

/** How an accountant takes goods out that no goods return can. */
export function outByHand(fyo: Fyo, receipt: string): string {
  const { open, cost } = accountsOf(fyo);
  return `the accountant takes them out with a stock issue against ${cost}, and an entry debits ${open} and credits ${cost} with their price on ${receipt}. The bill made from ${receipt} still offers them: correct its quantity to the goods kept`;
}
