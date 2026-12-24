/**
 * Issue 358: receipts whose goods went back to the supplier and left an amount
 * on goods received, not yet invoiced, that no document will clear: each unit
 * is billed or went back, and the debit notes are for just as many. Free units
 * needn't be billed, nor credited. Before
 * issue 358 a goods return took the receipt's average price, and its debit note
 * the price of a line. In every country. Read-only, for Month end.
 *
 * Only goods that a receipt has at several prices, billed at those prices: a
 * bill at another price leaves its difference there for another reason.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { storedCalendarDate } from 'utils/dates';
import { receivedNotBilledAccount } from './receiptDiscount';
import { decimalsOf } from './valuation';
import { entriesOnOpenGoods, namesDocument } from './wrongAmountsCorrected';

export interface OpenAfterReturn {
  receipt: string;
  date: string;
  party: string;
  /** The goods with several prices that went back. */
  items: string[];
  /** Its bills, debit notes and goods returns. */
  documents: { schemaName: string; name: string }[];
  /** Above 0: too much on the account's debit side, so the cost is too low. */
  amount: Money;
}

type Row = Record<string, string | number | null>;

const near = (n: number) => Math.round(n * 1e6) / 1e6;
const keyOf = (r: Row) => `${String(r.item)}\u0000${String(r.batch ?? '')}`;

export async function openAfterReturns(
  fyo: Fyo,
  toDate: string
): Promise<OpenAfterReturn[]> {
  const account = receivedNotBilledAccount(fyo);
  if (!account) return [];
  const { PurchaseReceipt, PurchaseInvoice } = ModelNameEnum;
  const day = (r: Row) => storedCalendarDate(r.date as string) ?? '';
  const live = async (schemaName: string, filters: Record<string, unknown>) =>
    (
      (await fyo.db.getAllRaw(schemaName, {
        fields: ['name', 'date', 'party', 'returnAgainst', 'backReference'],
        filters: { submitted: true, cancelled: false, ...filters } as Record<
          string,
          boolean
        >,
      })) as Row[]
    ).filter((r) => day(r) <= toDate);
  const linesOf = async (schemaName: string, parents: Row[], more = {}) =>
    parents.length
      ? ((await fyo.db.getAllRaw(schemaName, {
          fields: ['parent', 'item', 'batch', 'quantity', 'rate'],
          filters: {
            parent: ['in', parents.map((r) => String(r.name))],
            ...more,
          },
        })) as Row[])
      : [];

  // Few receipts have goods that went back: all else starts from those.
  const back = (
    await live(PurchaseReceipt, { returnAgainst: ['!=', ''] })
  ).filter((r) => r.returnAgainst);
  if (!back.length) return [];
  const receipts = await live(PurchaseReceipt, {
    name: ['in', [...new Set(back.map((r) => String(r.returnAgainst)))]],
  });
  const came = await linesOf(ModelNameEnum.PurchaseReceiptItem, receipts);
  const mixed = receipts.filter((r) => pricesOf(came, r).size > 0);
  if (!mixed.length) return [];
  const bills = (
    await live(PurchaseInvoice, {
      backReference: ['in', mixed.map((r) => String(r.name))],
    })
  ).filter((r) => !r.returnAgainst);
  // Or the receipt was made from its bill.
  const from = mixed.flatMap((r) => (r.backReference ? [r.backReference] : []));
  if (from.length)
    bills.push(
      ...(await live(PurchaseInvoice, { name: ['in', from] })).filter(
        (r) => !r.returnAgainst && !bills.some((b) => b.name === r.name)
      )
    );
  if (!bills.length) return [];
  const notes = await live(PurchaseInvoice, {
    returnAgainst: ['in', bills.map((r) => String(r.name))],
  });
  const sent = await linesOf(ModelNameEnum.PurchaseReceiptItem, back);
  const invoiced = await linesOf(
    ModelNameEnum.PurchaseInvoiceItem,
    [...bills, ...notes],
    { account }
  );
  const least = 10 ** -decimalsOf(fyo);
  const entries = await entriesOnOpenGoods(fyo, toDate);
  const out: OpenAfterReturn[] = [];
  for (const r of mixed) {
    const mine = {
      back: back.filter((x) => x.returnAgainst === r.name),
      bills: bills.filter(
        (x) => x.backReference === r.name || x.name === r.backReference
      ),
    };
    const its = notes.filter((n) =>
      mine.bills.some((b) => b.name === n.returnAgainst)
    );
    if (!mine.bills.length) continue;
    const units = (rows: Row[], of: Row[], key: string, isPaid = false) =>
      near(
        rows
          .filter(
            (l) =>
              of.some((x) => x.name === l.parent) &&
              keyOf(l) === key &&
              (!isPaid || Number(l.rate ?? 0) !== 0)
          )
          .reduce((a, l) => a + Math.abs(Number(l.quantity ?? 0)), 0)
      );
    const keys = new Set(
      [...came, ...invoiced]
        .filter((l) => [r, ...mine.bills].some((x) => x.name === l.parent))
        .map(keyOf)
    );
    const isClosed = [...keys].every((key) =>
      [false, true].some(
        (isPaid) =>
          near(
            units(came, [r], key, isPaid) - units(sent, mine.back, key, isPaid)
          ) ===
          near(
            units(invoiced, mine.bills, key, isPaid) -
              units(invoiced, its, key, isPaid)
          )
      )
    );
    if (!isClosed) continue;
    const prices = pricesOf(came, r);
    const items = [...prices.keys()].filter(
      (key) => units(sent, mine.back, key) > 0
    );
    if (!items.length) continue;
    if (!(await isAtPrices(mine.bills))) continue;
    const papers = [
      { schemaName: PurchaseReceipt, name: String(r.name) },
      ...mine.back.map((x) => ({
        schemaName: PurchaseReceipt,
        name: String(x.name),
      })),
      ...[...mine.bills, ...its].map((x) => ({
        schemaName: PurchaseInvoice,
        name: String(x.name),
      })),
    ];
    const amount = await leftOpen(fyo, account, papers, entries);
    if (!amount) continue;
    out.push({
      receipt: String(r.name),
      date: day(r),
      party: String(r.party ?? ''),
      items: [...new Set(items.map((key) => key.split('\u0000')[0]))].sort(),
      documents: papers.slice(1),
      amount,
    });
  }
  return out.sort((a, b) => (a.date + a.receipt < b.date + b.receipt ? -1 : 1));

  /** Whether each line of these bills is at a price of the receipt's. */
  async function isAtPrices(of: Row[]): Promise<boolean> {
    for (const b of of) {
      const rate = Number(
        (await fyo.getValue(PurchaseInvoice, String(b.name), 'exchangeRate')) ??
          1
      );
      const receipt = receipts.find(
        (r) => r.name === b.backReference || r.backReference === b.name
      )!;
      for (const l of invoiced.filter((x) => x.parent === b.name)) {
        const price = Number(l.rate ?? 0) * (rate || 1);
        const isIts = came.some(
          (c) =>
            c.parent === receipt.name &&
            keyOf(c) === keyOf(l) &&
            Math.abs(Number(c.rate ?? 0) - price) *
              Math.abs(Number(l.quantity ?? 0)) <=
              least
        );
        if (!isIts) return false;
      }
    }
    return true;
  }
}

type Paper = OpenAfterReturn['documents'][number];

/**
 * What these documents left on `account`, less what an accountant's entries
 * with one of their numbers took off it; null when nothing.
 */
export async function leftOpen(
  fyo: Fyo,
  account: string,
  papers: Paper[],
  entries: Awaited<ReturnType<typeof entriesOnOpenGoods>>
): Promise<Money | null> {
  const rows = (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['debit', 'credit', 'referenceType', 'referenceName'],
      filters: {
        account,
        reverted: false,
        referenceName: ['in', papers.map((p) => p.name)],
      },
    })) as Row[]
  ).filter((x) =>
    papers.some(
      (p) => p.schemaName === x.referenceType && p.name === x.referenceName
    )
  );
  const open = rows.reduce(
    (a, x) => a + Number(x.debit ?? 0) - Number(x.credit ?? 0),
    0
  );
  const taken = entries
    .filter((e) => papers.some((p) => namesDocument(e.text, p.name)))
    .reduce((a, e) => a + (e.net.get(account) ?? 0), 0);
  const least = 10 ** -decimalsOf(fyo);
  if (Math.abs(open + taken) <= least * (rows.length + 1)) return null;
  return fyo.pesa((open + taken).toFixed(decimalsOf(fyo)));
}

/** The goods that a receipt has at more than one price. */
function pricesOf(lines: Row[], receipt: Row): Map<string, Set<number>> {
  const all = new Map<string, Set<number>>();
  for (const l of lines) {
    if (l.parent !== receipt.name || !Number(l.quantity ?? 0)) continue;
    const its = all.get(keyOf(l)) ?? new Set<number>();
    all.set(keyOf(l), its.add(Number(l.rate ?? 0)));
  }
  return new Map([...all].filter(([, its]) => its.size > 1));
}
