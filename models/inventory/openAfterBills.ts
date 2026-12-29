/**
 * Issue 355: receipts whose bills left VAT on goods received, not yet invoiced.
 * Before issue 355 a bill was compared with the receipt's average price, so the
 * VAT of one for only some of the prices stayed there (or was added to goods
 * whose price had it). Bills posted then stay as they are, and nothing clears
 * the amount.
 *
 * Only companies that can't deduct the VAT, and receipts with the same goods at
 * several prices, where nothing more is to come: each unit is billed at its
 * price, went back or was free, and the debit notes are for just as many. What
 * is left is then VAT, or a discount, that the bills didn't put on the goods.
 * Read-only, for Month end. `isBack`: some went back to the supplier, so
 * entering the bills again needn't put it right.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { storedCalendarDate } from 'utils/dates';
import { byFamily } from './leftInFamilies';
import {
  countGoods,
  leftAfterReturns,
  leftOn,
  withEntries,
} from './openAfterReturns';
import type { LeftOpen, OpenAfterReturn } from './openAfterReturns';
import { openAtPrices, receivedNotBilledAccount } from './receiptDiscount';

type Row = Record<string, string | number | null>;
const { PurchaseReceipt, PurchaseInvoice } = ModelNameEnum;

type AfterBills = LeftOpen & { isBack: boolean };

/** With what the accountant's entries took off it; those with nothing aren't. */
export async function openAfterBills(
  fyo: Fyo,
  toDate: string
): Promise<(OpenAfterReturn & { isBack: boolean })[]> {
  const all = await leftAfterBills(fyo, toDate);
  const back = all.filter((x) => x.isBack).map((x) => x.receipt);
  return (await withEntries(fyo, toDate, all)).map((x) => ({
    ...x,
    isBack: back.includes(x.receipt),
  }));
}

/**
 * Issue 368: each receipt whose goods at several prices went back, with what
 * its documents left on the account. Null when neither reading can tell it,
 * or a document is still to come.
 */
export async function leftByDocuments(
  fyo: Fyo,
  toDate: string
): Promise<LeftOpen[]> {
  const all = await leftAfterReturns(fyo, toDate);
  if (all.every((x) => x.amount)) return byFamily(fyo, toDate, all);
  const bills = await leftAfterBills(fyo, toDate);
  const out = all.map((x) => {
    const its = bills.find((b) => b.receipt === x.receipt);
    if (x.amount || x.isToCome || !its) return x;
    return { ...x, amount: its.amount, withGoods: its.withGoods };
  });
  return byFamily(fyo, toDate, out);
}

async function leftAfterBills(fyo: Fyo, toDate: string): Promise<AfterBills[]> {
  const account = receivedNotBilledAccount(fyo);
  if (!account) return [];
  const day = (r: Row) => storedCalendarDate(r.date as string) ?? '';
  const live = async (schemaName: string, filters: Record<string, unknown>) =>
    (await fyo.db.getAllRaw(schemaName, {
      fields: ['name', 'date', 'party', 'returnAgainst', 'backReference'],
      filters: { submitted: true, cancelled: false, ...filters } as Record<
        string,
        boolean
      >,
    })) as Row[];
  const bills = (await live(PurchaseInvoice, { vatPostedTo: 'Cost' })).filter(
    (r) => r.backReference && !r.returnAgainst && day(r) <= toDate
  );
  if (!bills.length) return [];
  const names = [...new Set(bills.map((r) => String(r.backReference)))];
  const lines = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceiptItem, {
    fields: ['parent', 'item', 'batch', 'quantity', 'rate'],
    filters: { parent: ['in', names] },
  })) as Row[];
  const goodsOf = (receipt: string) => {
    const out = new Map<string, Set<number>>();
    for (const l of lines) {
      if (l.parent !== receipt || !Number(l.quantity ?? 0)) continue;
      const key = `${String(l.item)}\u0000${String(l.batch ?? '')}`;
      out.set(key, (out.get(key) ?? new Set()).add(Number(l.rate ?? 0)));
    }
    return out;
  };
  const isMixed = (receipt: string) =>
    [...goodsOf(receipt).values()].some((prices) => prices.size > 1);
  const mixed = names.filter(isMixed);
  if (!mixed.length) return [];
  const receipts = await live(PurchaseReceipt, { name: ['in', mixed] });
  const out: AfterBills[] = [];
  for (const r of receipts) {
    const receipt = String(r.name);
    const mine = (
      await live(PurchaseInvoice, { backReference: receipt })
    ).filter((b) => !b.returnAgainst);
    const papers = [
      { schemaName: PurchaseReceipt, rows: [r] },
      {
        schemaName: PurchaseReceipt,
        rows: await live(PurchaseReceipt, { returnAgainst: receipt }),
      },
      { schemaName: PurchaseInvoice, rows: mine },
      {
        schemaName: PurchaseInvoice,
        rows: await live(PurchaseInvoice, {
          returnAgainst: ['in', mine.map((b) => String(b.name))],
        }),
      },
    ];
    // Prices are counted over all of them: a later one is still to come.
    if (papers.some((p) => p.rows.some((x) => day(x) > toDate))) continue;
    const documents = papers.flatMap((p) =>
      p.rows.map((x) => ({ schemaName: p.schemaName, name: String(x.name) }))
    );
    const amount = await leftOn(fyo, account, documents);
    const isBack = papers[1].rows.length > 0;
    // Nothing left is an answer only where goods went back.
    if (amount.isZero() && !isBack) continue;
    const goods = goodsOf(receipt);
    let isDone = true;
    for (const key of goods.keys()) {
      // By their sum: one read as for another price has no more to come either.
      const open = await openAtPrices(fyo, receipt, key);
      const more = open?.reduce((n, x) => (x.price ? n + x.units : n), 0);
      isDone &&= more !== undefined && Math.abs(more) < 1e-6;
    }
    if (!isDone) continue;
    const several = [...goods].filter(([, prices]) => prices.size > 1);
    out.push({
      receipt,
      date: day(r),
      party: String(r.party ?? ''),
      items: [...new Set(several.map(([k]) => k.split('\u0000')[0]))].sort(),
      documents: documents.slice(1),
      amount,
      withGoods: amount,
      isToCome: false,
      hasFreeBack: false,
      waitsFor: null,
      isBack,
    });
  }
  await countGoods(fyo, account, toDate, out);
  return out.sort((a, b) => (a.date + a.receipt < b.date + b.receipt ? -1 : 1));
}
