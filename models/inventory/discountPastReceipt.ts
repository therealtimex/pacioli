/**
 * Issue 253: a supplier's bill that was made from a goods receipt takes no
 * discount when it has more goods than the receipt still has to bill: another
 * item, more units, or more of them at one of the receipt's prices. Nor when
 * the receipt has the item at several prices and the bill has it at another
 * one. A goods return after such a bill would leave the stock at another line's
 * price.
 *
 * Nor, when the receipt has an item of the bill at several prices, if at first
 * in, first out the bill leaves some of that item unbilled; or if the bill is
 * in another currency, with either valuation method: what one unit costs less
 * its discount is rounded to a cent there, and a debit note's line isn't found
 * among the receipt's prices again.
 *
 * And goods take one only on a bill that was made from their goods receipt
 * (`goodsWithoutReceipt`): on a bill of an order, or a typed one, nobody can
 * know whether the goods will come from the bill. If they come by the order, or
 * by a receipt of their own, they come in at the price before the discount, and
 * the difference stays on goods received, not yet invoiced. Asked only where a
 * discount is set: a draft from Frappe Books that has one posts as before.
 *
 * The others are asked for a changed draft, its approval and its posting; never
 * of what posted already. Read-only.
 */
import type { Fyo } from 'fyo';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { ModelNameEnum } from 'models/types';
import { unitsOfReceipt } from './billedAgain';
import type { UnitsOfReceipt } from './billedAgain';
import { severalPrices } from './billInParts';
import {
  askedAtPrices,
  freeAndOpen,
  linesAtNoPrice,
  pricesAsBilled,
  receivedNotBilledAccount,
} from './receiptDiscount';
import { inOneRead } from './readOnce';
import { list } from './stockWorth';
import { ValuationMethod } from './types';
import { valuationMethodOf } from './valuation';

const units = (n: number) => Math.round(n * 1000) / 1000;
const itemOf = (key: string) => key.split('\u0000')[0];

/** An item of which the bill has more than the receipt has left. */
interface Over extends UnitsOfReceipt {
  item: string;
  has: number;
}

const areLeft = (n: number) =>
  n === 0 ? 'none is left' : n === 1 ? '1 is left' : `${n} are left`;
const WRONG_COST =
  'If some of them went back later, they would leave the stock at a wrong cost';
const SPLIT =
  "A percentage is the same on both bills. Split an amount by the lines' amounts before the discount, rounded, and give the second bill what is left of it. A discount that the invoice gives for one line stays with that line";
const SOLD =
  'If some of them are already sold, the owner asks the accountant first';

const COMPARE =
  "Give all of them the supplier's invoice number (from the second on with partOfInvoice: true and partOfInvoiceTotal, the total printed on it; draft that one without the number first, and give the number with its discount). Then compare all of them together with the supplier's invoice: goods, discount, VAT and total. The discount and the VAT can each differ by 1 đồng, or one cent in another currency, for each further bill, and so the total by 2: that is rounding, tell the Human. If more differs, don't ask for the approval";
const GONE = 'has been sold, used, sent back or billed';
const ASK = 'ask the accountant before you enter the bill';
const NOT_AFTER =
  "Don't enter the price after the discount instead: a difference would stay on goods received, not yet invoiced";

/** Issue 253: why, for a page that says it in its own words. */
export interface SeveralPrices {
  /** Only some of the receipt is billed; or the bill's currency. */
  why: 'part' | 'currency';
  receipt: string;
  items: string[];
  currency: string;
}
interface Refused {
  words: string;
  /** The bill has more of an item than ever came in with its receipt. */
  isMore?: boolean;
  severalPrices?: SeveralPrices;
}

/** Why this bill's discount can't be taken, and what to do; or null. */
export const discountPastReceipt = async (
  fyo: Fyo,
  bill: Invoice
): Promise<string | null> =>
  (await discountPastReceiptFacts(fyo, bill))?.words ?? null;

export function discountPastReceiptFacts(
  fyo: Fyo,
  bill: Invoice
): Promise<Refused | null> {
  return inOneRead(fyo, () => whyPast(fyo, bill));
}

/**
 * Why a discount on the whole bill can't be entered on this one: it has goods
 * and wasn't made from their goods receipt; or null. A service, a fixed asset
 * or a cost takes one without a receipt.
 */
export async function goodsWithoutReceipt(
  fyo: Fyo,
  bill: Invoice
): Promise<string | null> {
  if (
    bill.schemaName !== ModelNameEnum.PurchaseInvoice ||
    bill.returnAgainst ||
    bill.backReference ||
    bill.getInvoiceDiscountAmount().isZero()
  )
    return null;
  const account = receivedNotBilledAccount(fyo);
  if (!account) return null;
  const goods = new Set<string>();
  for (const l of bill.items ?? [])
    if (
      l.item &&
      (l.account === account ||
        (await fyo.getValue(ModelNameEnum.Item, l.item, 'trackItem')))
    )
      goods.add(l.item);
  if (!goods.size) return null;
  return [
    `it has goods (${list([
      ...goods,
    ])}) and wasn't made from their goods receipt`,
    'With a discount on the whole bill, they could stay in stock at the price before it, and the difference on goods received, not yet invoiced',
    `Are they in already? Then make the bill from their goods receipt (draft_invoice_from_receipt) and give it the discount with update_draft_invoice; services on the same invoice can go on it too`,
    `Not yet? Wait until they are in, enter their goods receipt at the prices before the discount and without VAT, and make the bill from that one. Or enter each line at its price after the discount, on the goods receipt and on the bill`,
    'Never the price after the discount on the bill alone: the difference would stay there too',
  ].join('. ');
}

async function whyPast(fyo: Fyo, bill: Invoice): Promise<Refused | null> {
  const receipt = bill.backReference;
  if (bill.schemaName !== ModelNameEnum.PurchaseInvoice || bill.returnAgainst)
    return null;
  if (!receipt || !isVietnamCompany(fyo)) return null;
  if (bill.discountAfterTax || bill.getTotalDiscount().isZero()) return null;
  const account = receivedNotBilledAccount(fyo);
  if (!account) return null;
  const has = new Map<string, number>();
  // A service or a cost that the bill has too is no goods of a receipt.
  for (const l of (bill.items ?? []).filter((l) => l.account === account)) {
    const item = String(l.item);
    has.set(item, units((has.get(item) ?? 0) + Number(l.quantity ?? 0)));
  }
  const its = await unitsOfReceipt(fyo, receipt, account, bill.name);
  const over = [...has].flatMap(([item, n]): Over[] => {
    const sum = { item, has: n, came: 0, back: 0, billed: 0, left: 0 };
    for (const [key, x] of its.units) {
      if (itemOf(key) !== item) continue;
      for (const k of ['came', 'back', 'billed', 'left'] as const)
        sum[k] = units(sum[k] + x[k]);
    }
    return n > sum.left ? [sum] : [];
  });
  if (over.length)
    return {
      words: moreThanLeft(receipt, over, its.bills),
      isMore: over.some((x) => x.has > x.came),
    };
  const several: string[] = [];
  for (const item of has.keys()) {
    // A batch at one price can't meet another's. That holds only where the
    // bill's lines name the receipt's batches: else over all of them.
    const came = [...its.units.keys()].filter((key) => itemOf(key) === item);
    const billed = (bill.items ?? [])
      .filter((l) => l.account === account && String(l.item) === item)
      .map((l) => `${item}\u0000${(l.batch as string) || ''}`);
    const isByBatch = billed.every((key) => came.includes(key));
    const groups = isByBatch
      ? came.map((key) => [key])
      : [[...new Set([...came, ...billed])]];
    for (const keys of groups)
      if ((await pricesAsBilled(bill, receipt, keys)) > 1) {
        several.push(item);
        break;
      }
  }
  const refused = (why: SeveralPrices['why']): Refused => {
    const facts = {
      why,
      receipt,
      items: several,
      currency: String(bill.currency),
    };
    return { words: severalWords(facts), severalPrices: facts };
  };
  if (several.length && bill.isMultiCurrency) return refused('currency');
  // Now a bill in another currency has each item at one price: its rounding.
  const at = bill.isMultiCurrency ? [] : await overAtPrices(bill, receipt, has);
  if (at.length)
    return {
      words: `it has a discount, and other prices than ${receipt}: ${list(
        at
      )}. ${WRONG_COST}. Check both against the supplier's invoice. The bill is wrong: correct it. The receipt is wrong: with the Human's go-ahead discard this bill, cancel the receipt, receive the goods again at the invoice's prices, before the discount and without VAT, and make the bill from the new receipt. ${SOLD}`,
    };
  return several.length &&
    valuationMethodOf(fyo) === ValuationMethod.FIFO &&
    (await leavesSome(fyo, bill, receipt, account, its.units, several))
    ? refused('part')
    : null;
}

/** Whether some of `items` that cost something stay without a bill. */
async function leavesSome(
  fyo: Fyo,
  bill: Invoice,
  receipt: string,
  account: string,
  its: Map<string, UnitsOfReceipt>,
  items: string[]
): Promise<boolean> {
  const left = new Map<string, number>();
  const add = (item: string, n: number) =>
    left.set(item, units((left.get(item) ?? 0) + n));
  for (const [key, x] of its)
    add(
      itemOf(key),
      x.left - (await freeAndOpen(fyo, receipt, key, bill.name))
    );
  for (const l of bill.items ?? [])
    if (l.account === account && !l.rate?.isZero())
      add(String(l.item), -Number(l.quantity ?? 0));
  return items.some((item) => (left.get(item) ?? 0) > 0);
}

/** finance-architect's words. */
function severalWords({ why, receipt, items, currency }: SeveralPrices) {
  const its = list(items);
  return (
    why === 'part'
      ? [
          `this bill is for only a part of ${receipt}, and that goods receipt has ${its} at several prices`,
          'With a discount on such a bill, the goods can get a wrong cost when some go back later',
          `Is the supplier's bill for all of ${receipt}? Then bill all of it, with the discount`,
          `If not, and nothing of ${receipt} has been sold, used, sent back or billed: ask for its cancellation, enter a goods receipt for each price with the same date, and draft the bill from the one that it is for, with the discount`,
          'Is it for goods of several of them? Then draft a bill for each, and divide a discount given as an amount by their values',
          COMPARE,
          `If the bill isn't for all of ${receipt}, and something of it ${GONE}, ${ASK}`,
          NOT_AFTER,
        ]
      : [
          `this bill has a discount and is in ${currency}, and ${receipt} has ${its} at several prices`,
          'When some go back later, the goods can get a wrong cost',
          `If nothing of ${receipt} has been sold, used, sent back or billed: ask for its cancellation, enter a goods receipt for each price with the same date, and draft a bill from each, all at the same exchange rate`,
          'Divide a discount given as an amount by their values',
          COMPARE,
          `If something of ${receipt} ${GONE}, ${ASK}`,
          NOT_AFTER,
        ]
  ).join('. ');
}

function moreThanLeft(receipt: string, over: Over[], bills: string[]): string {
  const of = (rows: Over[], n: (x: Over) => number) =>
    list(rows.map((x) => `${units(n(x))} of ${x.item}`));
  const went = (x: Over) =>
    [
      ...(x.back ? [`${x.back} went back`] : []),
      ...(x.billed
        ? [
            `${x.billed} ${x.billed === 1 ? 'is' : 'are'} billed by ${list(
              bills
            )}`,
          ]
        : []),
    ].join(' and ');
  const rest = over.filter((x) => x.has > x.came);
  const out = [
    `it has a discount, and more goods than ${receipt} has left to bill: ${list(
      over.map(
        (x) =>
          `${x.has} of ${x.item}, and ${areLeft(x.left)}${
            went(x) ? `, as ${went(x)}` : ''
          }`
      )
    )}`,
  ];
  const gone = over.filter((x) => x.back);
  const twice = over.filter((x) => x.billed);
  if (rest.length) {
    out.push(
      WRONG_COST,
      `So bill only what ${receipt} has left. When the rest has come in, enter a goods receipt for it and make another bill from that one`,
      SPLIT,
      "Both bills take the supplier's one invoice number (the second with partOfInvoice: true and partOfInvoiceTotal, the total printed on it; draft that one without the number first, and give the number with its discount). Then compare both bills together with the supplier's invoice: goods, discount, VAT and total"
    );
    if (gone.length || twice.length)
      out.push(
        "What went back or is billed already isn't part of the rest: ask the Human what the supplier sent for it"
      );
    return out.join('. ');
  }
  if (twice.length) {
    out.push(
      `Ask the Human which goods this invoice is for. Those of ${receipt}: bill only what it has left. Those of another delivery: discard this bill, and make it from that delivery's goods receipt once they are in. The same goods billed twice: ask the supplier`
    );
    if (gone.length)
      out.push(
        "What went back isn't left to bill: ask the Human what the supplier sent for it"
      );
    return out.join('. ');
  }
  const left = over.filter((x) => x.left);
  const its = of(left, (x) => x.left);
  const isAll = over.every((x) => x.has === x.came);
  if (!left.length && !isAll) {
    out.push('The owner asks the accountant how to enter it');
    return out.join('. ');
  }
  out.push(
    'Ask the Human what the supplier sent, or will send, for what went back'
  );
  if (left.length)
    out.push(
      `An invoice for only ${its}: bill that, with its part of the discount`
    );
  if (!isAll) {
    out.push(
      'Any other invoice: the owner asks the accountant how to enter it'
    );
    return out.join('. ');
  }
  out.push(
    `The invoice for ${of(over, (x) => x.has)} and a credit note for ${of(
      over,
      (x) => x.has - x.left
    )}: with the Human's go-ahead cancel the goods return, bill all of it with the whole discount, then create_draft_credit_note for what went back and draft_stock_return_for_note`,
    left.length
      ? `The same goods again, on this invoice: bill ${its}, with its part of the discount. When the others are in, enter a goods receipt for them and make another bill from that one, with the rest of the discount (the same invoice number, partOfInvoice: true and partOfInvoiceTotal, the total printed on it; draft that one without the number first, and give the number with its discount)`
      : 'The same goods again, on this invoice: discard this bill, and make it from their goods receipt once they are in',
    "Neither yet: ask the supplier for one of them first. If the goods return can't be cancelled, the owner asks the accountant"
  );
  return out.join('. ');
}

/**
 * Of goods that the receipt has at several prices: those that the bill has at
 * another price, else more at one of the prices than the receipt has at it.
 */
async function overAtPrices(
  bill: Invoice,
  receipt: string,
  items: Map<string, number>
): Promise<string[]> {
  const { fyo } = bill;
  const out: string[] = [];
  const money = (price: number) => fyo.format(fyo.pesa(price), 'Currency');
  for (const key of await severalPrices(fyo, receipt)) {
    const item = itemOf(key);
    if (!items.has(item)) continue;
    const fresh = await linesAtNoPrice(bill, receipt, key);
    if (fresh.length) {
      out.push(
        ...fresh.map(
          (l) =>
            `${l.units} of ${item} at ${money(
              l.price
            )}, and ${receipt} has none at that price`
        )
      );
      continue;
    }
    const ways = (await askedAtPrices(bill, receipt, key)).map((at) =>
      at.flatMap((x) => {
        const open = Math.max(0, units(x.came - x.back - x.billed + x.noted));
        if (!(units(x.asked) > open)) return [];
        return [
          `${units(x.asked)} of ${item} at ${money(x.price)}, and ${areLeft(
            open
          )} at that price`,
        ];
      })
    );
    // Where its prices fit two ways, one that is right is enough.
    if (ways.length && ways.every((w) => w.length)) out.push(...ways[0]);
  }
  return out;
}
