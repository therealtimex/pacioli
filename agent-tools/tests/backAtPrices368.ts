/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 368, for its specs: a Vietnamese company, the same goods at several
 * prices on one receipt, and what happens to them; what 3389 really has, and
 * what Month end says of it. Synthetic (shared rule 9).
 */
import { periodCloseCheck } from '../tools/periodClose';
import { asBefore } from './linePrices358';
import { Any } from './vatCompany287';
import { day, goods, METHODS } from './vatGoods287';

export { METHODS };
export type Method = typeof METHODS[number];
export const [T8, T10] = ['VAT-8-IN', 'VAT-10-IN'];
/** Units, price, and the bill's VAT. */
export type Line = [number, number, string?];
export const [YEAR_END, YEAR_START] = ['2026-12-31', '2026-01-01'];
/** Deducts no VAT, is in no VAT group that does, and one that deducts it. */
export const WHO = ['household', 2, 'tt133'] as const;
export type Who = typeof WHO[number];

const SALE = { price: 150000 };

export async function start(
  method: Method,
  who: Who,
  lines: Line[],
  {
    discount = 0,
    inside,
    other,
    of,
  }: { discount?: number; inside?: Any; other?: Line; of?: string } = {}
) {
  const g = inside ?? ((await goods(method, who)) as Any);
  const { fyo } = g;
  // `of`: the same goods as another receipt's.
  const item = of ?? ((await g.item()) as string);
  let n = 0;
  const next = () => `2026-12-${String(++n).padStart(2, '0')}`;
  const receipt = await g.receive(
    [
      ...lines.map(([quantity, rate]) => ({ item, quantity, rate })),
      // Goods of another kind on the same receipt, on no bill yet.
      ...(other
        ? [{ item: await g.item(), quantity: other[0], rate: other[1] }]
        : []),
    ],
    next()
  );
  const receiptName = receipt.name as string;
  const bills: Any[] = [];
  const bill = async (its = lines, date = next()) => {
    const doc = await g.post(
      'PurchaseInvoice',
      {
        party: 'NCC',
        date: day(date),
        account: g.acc('331'),
        backReference: receiptName,
      },
      its.map(([quantity, rate, tax]) => ({
        item,
        account: g.acc('3389'),
        rate,
        quantity,
        ...(tax ? { tax } : {}),
        ...(discount && rate ? { itemDiscountPercent: discount } : {}),
      }))
    );
    bills.push(doc);
    return doc;
  };
  /** `units` of line `i` go back, as v0.4.53 posted it, or as now. */
  const send = (i: number, units: number, isNow = false, date = next()) => {
    const post = () => g.sendBack(receipt, item, date, units, lines[i][1]);
    return isNow ? post() : asBefore(post);
  };
  const sell = (units: number, date = next()) => g.ship(item, date, units);
  const use = (units: number, date = next()) => g.issue(item, date, units);
  /** A customer brings `units` of `sale` back. */
  const back = (sale: Any, units: number) =>
    g.post(
      'Shipment',
      { party: 'KH', date: day(next()), returnAgainst: sale.name },
      [{ item, location: g.location, quantity: -units, rate: SALE.price }]
    );
  /** The debit note for `units` of line `i`. */
  const note = async (i: number, units: number, date = next()) => {
    const doc = await bills[0].getReturnDoc();
    await doc.set('date', day(date));
    await doc.set('returnReason', 'Trả lại hàng');
    const [, rate, tax] = lines[i];
    const mine = doc.items.find(
      (l: Any) => (l.tax || undefined) === tax && l.rate.float === rate
    );
    for (let k = doc.items.length - 1; k >= 0; k--)
      if (doc.items[k] !== mine) await doc.remove('items', k);
    await mine.set('quantity', -units);
    await doc.sync();
    await doc.submit();
    return doc;
  };
  /** `amount` on the debit side of 3389 (below 0: credit), against 632. */
  const entry = async (
    amount: number,
    remark = `for ${receiptName}`,
    date = YEAR_END
  ) => {
    const doc = fyo.doc.getNewDoc('JournalEntry', {
      entryType: 'Journal Entry',
      date: day(date),
      userRemark: remark,
    });
    for (const [code, a] of [
      ['3389', amount],
      ['632', -amount],
    ] as const)
      await doc.append('accounts', {
        account: g.acc(code),
        debit: fyo.pesa(Math.max(a, 0)),
        credit: fyo.pesa(Math.max(-a, 0)),
      });
    await doc.sync();
    await doc.submit();
    return doc;
  };
  /** What 3389 has in the books, more than 0 on its debit side. */
  const open = async (): Promise<number> =>
    Math.round((await g.balances('3389'))['3389'] ?? 0);
  /** Month end on 31 December, or the day given. */
  const said = async (toDate = YEAR_END) => {
    const all = (await periodCloseCheck({ fyo } as Any, {
      fromDate: `${toDate.slice(0, 7)}-01`,
      toDate,
    })) as Any;
    const lines_ = ((all.wrongAmounts?.lines ?? []) as Any[]).filter((l) =>
      l.receipts.includes(receiptName)
    );
    const after = ((all.openAfterReturns?.receipts ?? []) as Any[]).filter(
      (x) => x.receipt === receiptName
    );
    const amounts = [
      ...lines_.flatMap((l) => l.open as Any[]),
      ...after,
    ].filter((x) => x.receipt === receiptName);
    return {
      line: lines_[0],
      /** How many answers there are for the receipt. */
      count: lines_.length + after.length,
      after: after[0],
      /** What the one answer names on 3389. */
      amount: amounts.length ? Number(amounts[0].amount) : 0,
      words: lines_.map((l) => l.words.en as string).join(' '),
      steps: ((all.wrongAmounts?.steps ?? []) as Any[])
        .map((s) => s.en as string)
        .join(' '),
    };
  };
  return {
    g,
    item,
    receipt: receiptName,
    bills,
    bill,
    send,
    sell,
    use,
    back,
    note,
    entry,
    open,
    said,
  };
}
export type Books = Awaited<ReturnType<typeof start>>;
/** Whether the page asks for an entry on 3389. */
export const asksForEntry = (s: Awaited<ReturnType<Books['said']>>) =>
  /To correct 3389|still wrong: (credit|debit) 3389/.test(
    `${s.words} ${s.steps}`
  ) || Boolean(s.after);
