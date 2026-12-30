/**
 * A household's bill in another currency (its VAT is in the goods' cost): the
 * bill rounds its VAT to a cent for all its lines together, a debit note for its
 * own. So the note asks for a few đồng more, or less, than the bill put on the
 * goods that go back: they couldn't leave the stock, or left a value there. That
 * difference goes from goods received, not yet invoiced, to the cost of goods
 * sold. The supplier's account stays as on the supplier's credit note.
 */
import type { Fyo } from 'fyo';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { foreignBaseAmounts } from 'models/baseModels/Invoice/foreignInvoice';
import { vatInCostOf } from 'models/baseModels/Invoice/vatInCost';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { getCurrencyMinorUnit } from 'utils/currency';
import type { NoteSwap } from './noteSwaps';
import { priceSwaps, storedSwaps } from './noteSwaps';
import { quantityText } from './quantities';
import { PostedNotes, shareOff } from './receiptBilling';
import type { NoteBackPart } from './receiptBilling';
import {
  receiptLineDiscounts,
  receiptOf,
  receivedNotBilledAccount,
} from './receiptDiscount';
import { decimalsOf } from './valuation';

/** A line on goods received: as positive amounts, also a note's. */
interface CentLine {
  index: number;
  /** Lines of the same goods at the same price and with the same VAT. */
  like: string;
  units: number;
  /** What it posts there, with its VAT. */
  net: Money;
  /** Of its price, what isn't in `net`; less than nothing for VAT. */
  off: Money;
  /** How many of its amounts were rounded to a cent. */
  rounded: number;
}

async function linesOn(doc: Invoice, account: string): Promise<CentLine[]> {
  const { fyo } = doc;
  await doc.loadTaxBase();
  const { lines } = foreignBaseAmounts(doc);
  const inCost = await vatInCostOf(doc);
  const discounts = await receiptLineDiscounts(doc);
  const cent = centOf(doc);
  return (doc.items ?? []).flatMap((l, index) => {
    const quantity = Number(l.quantity ?? 0);
    if (l.account !== account || !quantity) return [];
    const signed = (m: Money) => (doc.isReturn ? m.neg() : m);
    const vat = inCost?.shares.get(index);
    const its = discounts.find((d) => d.index === index);
    const exact = (l.rate?.float ?? 0) * Math.abs(quantity);
    const isWhole =
      Math.abs(exact / cent - Math.round(exact / cent)) < 1e-6 * (1 + exact);
    return [
      {
        index,
        like: JSON.stringify([
          l.item,
          l.batch || '',
          l.rate?.store ?? '',
          l.tax || '',
        ]),
        units: Math.abs(quantity),
        net: signed(lines[index].add(vat ?? fyo.pesa(0))),
        off: its ? signed(its.discount) : fyo.pesa(0),
        rounded:
          Number(!!vat && !vat.isZero()) +
          Number(!isWhole) +
          Number(!!doc.enableDiscounting),
      },
    ];
  });
}

const centOf = (doc: Invoice) =>
  10 ** -(getCurrencyMinorUnit(String(doc.currency))?.decimals ?? 2);

/** Those of a batch's notes that aren't posted yet, worked out once each. */
type Known = Map<string, Promise<NoteSwap[]>>;

/**
 * What a debit note that is being posted puts on the cost of goods sold, by its
 * lines. Each time against the bill's own amount for all that its notes took
 * back so far, so that no differences add up. None when it is more than those
 * amounts' own rounding: then it is something else, and nothing is changed.
 */
export async function noteCents(
  note: Invoice,
  parts: NoteBackPart[],
  read = new PostedNotes(note.fyo),
  known: Known = new Map()
): Promise<NoteSwap[]> {
  const { fyo } = note;
  const account = receivedNotBilledAccount(fyo);
  if (!account || !note.isMultiCurrency || !note.returnAgainst) return [];
  const load = async (name: string) =>
    (await fyo.doc.getDoc(ModelNameEnum.PurchaseInvoice, name)) as Invoice;
  const bill = await load(note.returnAgainst);
  const rate = Number(bill.exchangeRate);
  // Another exchange rate is no rounding.
  if (!rate || Number(note.exchangeRate) !== rate) return [];
  const receipt = await receiptOf(bill);
  if (!receipt || !(await vatInCostOf(bill))) return [];
  if (!(await read.bill(bill)).length) return [];
  const mine = await linesOn(note, account);
  const billed = await linesOn(bill, account);
  const zero = fyo.pesa(0);
  const sum = (list: Money[]) => list.reduce((a, m) => a.add(m), zero);
  /** What a note took off the account for a line, and its units at the rate. */
  const took = (l: CentLine, its: NoteBackPart[], cents: Money) => {
    const own = its.filter((p) => p.index === l.index);
    const extra = sum(own.map((p) => p.toStock.add(p.toSales)));
    return { l, value: l.net.add(extra).add(cents), rated: own[0]?.rated ?? 0 };
  };
  const before: ReturnType<typeof took>[] = [];
  const add = async (
    other: Invoice,
    its: NoteBackPart[],
    cents: NoteSwap[]
  ) => {
    for (const l of await linesOn(other, account))
      before.push(
        took(l, its, cents.find((c) => c.index === l.index)?.amount ?? zero)
      );
  };
  for (const { name } of (await fyo.db.getAllRaw(note.schemaName, {
    fields: ['name'],
    filters: { returnAgainst: bill.name!, submitted: true, cancelled: false },
  })) as { name: string }[]) {
    if (name === note.name) continue;
    const other = await load(name);
    // That one moved a value between lines: which has what isn't told here.
    if ((await storedSwaps(other)).length) return [];
    if (Number(other.exchangeRate) !== rate) return [];
    const its = await read.parts(other);
    await add(other, its, await storedCents(other));
  }
  // In a batch, those it posts before this one, as they will post.
  for (const other of await note.plannedReturnsBefore()) {
    if ((await priceSwaps(other)).length) return [];
    if (Number(other.exchangeRate) !== rate) return [];
    const its = await read.parts(other);
    const own = known.get(other.name!) ?? noteCents(other, its, read, known);
    known.set(other.name!, own);
    await add(other, its, await own);
  }
  const decimals = decimalsOf(fyo);
  const least = 10 ** -decimals;
  const out: NoteSwap[] = [];
  for (const like of new Set(mine.map((l) => l.like))) {
    const own = mine.filter((l) => l.like === like);
    const its = billed.filter((l) => l.like === like);
    const all = [
      ...before.filter((x) => x.l.like === like),
      ...own.map((l) => took(l, parts, zero)),
    ];
    const count = (list: CentLine[]) =>
      Math.round(list.reduce((a, l) => a + l.units, 0) * 1e6) / 1e6;
    const of = count(its);
    const back = count(all.map((x) => x.l));
    if (!of || back > of || own.every((l) => l.off.isZero())) continue;
    const rated = all.reduce((a, x) => a + x.rated, 0);
    const net = sum(its.map((l) => l.net));
    // Of half a đồng, goods sold before took the larger part. Those still here
    // take what is left then, or their value would end below zero.
    const isHere = parts.some(
      (p) => p.noted && own.some((l) => l.index === p.index)
    );
    const share = isHere
      ? net.sub(shareOff(fyo, net, Math.round((of - back) * 1e6) / 1e6, of))
      : shareOff(fyo, net, back, of);
    const want = share.add(
      shareOff(fyo, sum(its.map((l) => l.off)), rated, of)
    );
    const cents = want.sub(sum(all.map((x) => x.value))).round(decimals);
    const amount = fyo.pesa(cents);
    if (amount.abs().float < least) continue;
    const lines = [...its, ...all.map((x) => x.l)];
    const halves = lines.reduce((a, l) => a + l.rounded, 0);
    // Half a cent for each, and each row's own rounding to the books' currency.
    const most = (halves * centOf(bill) * rate) / 2 + least * lines.length;
    if (amount.abs().float > most) continue;
    const { index } = own[own.length - 1];
    const line = note.items![index];
    out.push({
      index,
      units: 0,
      amount,
      inStock: zero,
      gone: [
        {
          account: fyo.singles.InventorySettings?.costOfGoodsSold as string,
          amount,
          dims: { costCenter: line.costCenter, project: line.project },
        },
      ],
      cents: { receipt, location: await placeOn(fyo, receipt, line.item) },
    });
  }
  return out;
}

/** Where the goods came in: a company needs no default location. */
async function placeOn(fyo: Fyo, receipt: string, item: unknown) {
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceiptItem, {
    fields: ['location'],
    filters: { parent: receipt, item: String(item) },
  })) as { location?: string }[];
  return row?.location;
}

/** Those of a posted note, as its rows say. */
export const storedCents = async (note: Invoice): Promise<NoteSwap[]> =>
  (await storedSwaps(note, 'cents')).filter((s) => s.cents);
