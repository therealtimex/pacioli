/**
 * Issue 343: a supplier's new bill for units that a debit note took off.
 *
 * The new bill's VAT or discount is worked out against what the note left on
 * goods received, not yet invoiced (3389). Without the note, both bills would
 * be for the same units, so the note is cancelled after the new bill, never
 * before it.
 */
import type { Fyo } from 'fyo';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  cannotDeductVatOn,
  vatDayOf,
} from 'models/baseModels/Invoice/vatInCost';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { companyToday } from 'models/companyTimeZone';
import { ModelNameEnum } from 'models/types';
import { EVERY_DAY, postedAt, receiptBilling } from './receiptBilling';
import type { ReceiptBilling } from './receiptBilling';
import { whatIsntTold } from './averagePrices';
import { inPartsUnknown, isByUnits, severalPrices } from './billInParts';
import { keptGoods } from './keptVat';
import {
  askedAtPrices,
  openAtPrices,
  receiptDiscountParts,
  receiptLineDiscounts,
  receivedNotBilledAccount,
} from './receiptDiscount';
import { inOneRead } from './readOnce';
import { receiptEvents } from './receiptEvents';
import { refsOf, StandsFirstError } from './standsFirst';
import {
  decimalsOf,
  receiptLotsLeft,
  sourceOf,
  valuationMethodOf,
} from './valuation';

const standing = { submitted: true, cancelled: false };
const type = ModelNameEnum.PurchaseInvoice;
const units = (n: number) => Math.round(n * 1000) / 1000;
const keyOf = (l: { item?: unknown; batch?: unknown }) =>
  `${String(l.item ?? '')}\u0000${String(l.batch || '')}`;
const itemOf = (key: string) => key.split('\u0000')[0];

/**
 * The bills made from `note`'s receipt that posted after it and have one of
 * its items (and batches), the latest first.
 */
export async function billsAfterNote(
  fyo: Fyo,
  note: Invoice,
  without?: Set<string>
): Promise<string[]> {
  const account = receivedNotBilledAccount(fyo);
  if (!note.returnAgainst || !account || !isVietnamCompany(fyo)) return [];
  if (note.schemaName !== type) return [];
  const [source] = (await fyo.db.getAllRaw(type, {
    fields: ['backReference'],
    filters: { name: note.returnAgainst },
  })) as { backReference: string | null }[];
  if (!source?.backReference) return [];
  const bills = (
    (await fyo.db.getAllRaw(type, {
      fields: ['name', 'returnAgainst'],
      filters: { backReference: source.backReference, ...standing },
    })) as { name: string; returnAgainst: string | null }[]
  )
    .filter((b) => !b.returnAgainst && b.name !== note.returnAgainst)
    .map((b) => b.name)
    .filter((name) => !without?.has(sourceOf(type, name)));
  if (!bills.length) return [];
  const times = await postedAt(fyo, [note.name!, ...bills]);
  const at = times.get(note.name!) ?? '';
  const its = new Set(
    (note.items ?? []).filter((l) => l.account === account).map(keyOf)
  );
  const lines = (await fyo.db.getAllRaw(`${type}Item`, {
    fields: ['parent', 'item', 'batch'],
    filters: { parent: ['in', bills], account },
  })) as { parent: string; item: string; batch: string | null }[];
  return bills
    .filter((name) => (times.get(name) ?? '') > at)
    .filter((name) => lines.some((l) => l.parent === name && its.has(keyOf(l))))
    .sort((a, b) => ((times.get(a) ?? '') < (times.get(b) ?? '') ? 1 : -1));
}

/**
 * Per item and batch of `note`, the units of its receipt that no bill is for
 * now, when the goods were billed more than once: by `bills` after the note,
 * or, with none after it, by its own bill after another note. Else null.
 */
export async function openAfterNote(
  fyo: Fyo,
  note: Invoice
): Promise<{ bills: string[]; units: Map<string, number> } | null> {
  const account = receivedNotBilledAccount(fyo);
  const bills = await billsAfterNote(fyo, note);
  if (!account || note.schemaName !== type || !note.returnAgainst) return null;
  if (!isVietnamCompany(fyo)) return null;
  const receipt = (await fyo.getValue(
    type,
    note.returnAgainst,
    'backReference'
  )) as string | null;
  if (!receipt) return null;
  const own = new Set(
    (note.items ?? []).filter((l) => l.account === account).map(keyOf)
  );
  let keys = [...(await unitsIn(fyo, bills, type, account)).keys()];
  if (!bills.length) {
    const { bills: all, notes } = await documentsOf(fyo, receipt);
    const others = notes.filter((n) => n !== note.name);
    if (all.length < 2 || !others.length) return null;
    const noted = await unitsIn(fyo, others, type, account);
    keys = [...own].filter((k) => noted.has(k));
  }
  if (!keys.length) return null;
  const open = await openUnits(fyo, receipt, account);
  return { bills, units: new Map(keys.map((k) => [k, open.get(k) ?? 0])) };
}

/** Refuses to cancel a debit note while its units are billed again. */
export async function assertNotBilledAgain(
  note: Invoice,
  without?: Set<string>
): Promise<void> {
  const bills = await billsAfterNote(note.fyo, note, without);
  if (!bills.length) return;
  throw new StandsFirstError(
    note.fyo
      .t`${note.name!} can't be cancelled while its goods are billed again. Cancel ${bills.join(
      ', '
    )} first.`,
    refsOf(type, bills)
  );
}

/** A receipt's posted bills and debit notes, but `except`. */
async function documentsOf(fyo: Fyo, receipt: string, except?: string) {
  const bills = (
    (await fyo.db.getAllRaw(type, {
      fields: ['name', 'returnAgainst'],
      filters: { backReference: receipt, ...standing },
    })) as { name: string; returnAgainst: string | null }[]
  )
    .filter((b) => !b.returnAgainst && b.name !== except)
    .map((b) => b.name);
  const notes = bills.length
    ? (
        (await fyo.db.getAllRaw(type, {
          fields: ['name'],
          filters: { returnAgainst: ['in', bills], ...standing },
        })) as { name: string }[]
      ).map((n) => n.name)
    : [];
  return { bills, notes };
}

/**
 * Whether bills of `receipt` can put VAT or a discount on `key`: a company that
 * can't deduct the VAT, or one of `bills` with a discount on these goods.
 */
async function putsOnGoods(
  fyo: Fyo,
  bills: Invoice[],
  key: string,
  date: string
): Promise<boolean> {
  if (await cannotDeductVatOn(fyo, date)) return true;
  for (const bill of bills)
    for (const l of await receiptLineDiscounts(bill))
      if (keyOf(bill.items?.[l.index] ?? {}) === key) return true;
  return false;
}

const billsOf = (fyo: Fyo, names: string[]) =>
  Promise.all(names.map((n) => fyo.doc.getDoc(type, n) as Promise<Invoice>));

/**
 * Issue 371: goods that the receipt has at several prices, or some for free, and
 * that a debit note took off a bill: a new bill isn't for those again. Which
 * units it would be for isn't told.
 */
const besideNote = (item: string, notes: string[], receipt: string) => {
  const its = notes.join(', ');
  return `${item}: ${its} took some of it off a bill, and ${receipt} has it at more than one price. So a new bill can only be for goods that no bill was for yet. Does this bill replace an earlier one? If none of these goods went back to the supplier, or were sold or used since, cancel ${its} and the earlier bill, and enter this one. If some were, or if Pacioli refuses to cancel one of them, enter again those you cancelled. Then enter a debit note for what is left of the earlier bill, without sending goods back, and enter this bill without the receipt. If it replaces none, enter this bill without the receipt. Don't receive the goods again. If its VAT can't be deducted, ask the accountant about what stays on goods received, not yet invoiced`;
};

/** The new bill instead of an earlier one: the supplier is owed once. */
const REPLACES =
  "enter a debit note for what is left of the earlier bill, without sending goods back, and enter this bill without the receipt. Don't receive the goods again. Ask the accountant about what stays on goods received, not yet invoiced, if its VAT can't be deducted or a bill has a discount";

/**
 * Issue 371: goods went back before a bill for just as many as were kept, but
 * for others. What it put on them was posted for the goods kept, and a debit
 * note shows now that it was for some that went back: what a further bill is
 * for isn't told. Entered first, this bill is right.
 */
const besideGuess = (
  item: string,
  notes: string,
  bills: string,
  receipt: string
) =>
  `${item}: some of it went back to the supplier before its first bill, and that bill is for just as many as were kept of ${receipt}. ${notes} shows that it was for others, so Pacioli can't tell what a new bill adds. Is this bill for goods that no bill was for yet? Then cancel ${notes}, then ${bills}. Enter this bill first, then those again, the debit note last. If Pacioli refuses to cancel one of them, enter again those you cancelled, and enter this bill without the receipt. Does it replace an earlier bill? If none of these goods were sold or used since, cancel ${notes}, then ${bills}, and enter only this bill. If some were, or if Pacioli refuses, enter again those you cancelled. Then ${REPLACES}`;

/** Issue 371: which goods went back for a debit note isn't told. */
const besideEither = (
  item: string,
  notes: string,
  receipt: string,
  its: { isSold: boolean; isAverage: boolean }
) => {
  const why = its.isSold
    ? `some of it was sold, used or moved before the goods of ${notes} went back, so others can go back for them`
    : `some of it went back to the supplier without a debit note, and ${notes} is for some that hadn't gone back, or not from a bill`;
  // At average cost what the way out moves needs goods to be on.
  const then = its.isAverage
    ? 'If none of these goods are left in stock, cancel nothing and enter this bill without the receipt. Else cancel'
    : 'Then cancel';
  return `${item}: ${why}. ${receipt} has it at more than one price, so Pacioli can't tell what a new bill adds. Is this bill for goods that no bill was for yet? ${then} ${notes}, enter this bill, then enter the debit note again. If the goods of that note went back since, cancel their goods return first, and enter it again last. If Pacioli refuses to cancel one of them, enter again those you cancelled, and enter this bill without the receipt. Does it replace an earlier bill? Then cancel nothing: ${REPLACES}`;
};

/** Issue 371: why a new bill beside `notes` isn't told, or null when it is. */
async function whyUntold(
  fyo: Fyo,
  receipt: string,
  key: string,
  { bills, notes }: { bills: string[]; notes: string[] }
): Promise<string | null> {
  if (!notes.length) return null;
  const opts = { byPrice: true };
  const its = await receiptEvents(fyo, receipt, [itemOf(key)], opts);
  const least = 10 ** -decimalsOf(fyo);
  const { isGuess, isEitherBack, hasLeftFirst } = whatIsntTold(
    its.get(key) ?? [],
    least
  );
  const isAverage = valuationMethodOf(fyo) !== 'FIFO';
  const names = notes.join(', ');
  if (isGuess)
    return besideGuess(itemOf(key), names, bills.join(', '), receipt);
  if (!isEitherBack && (isAverage || !hasLeftFirst)) return null;
  const isSold = !isEitherBack;
  return besideEither(itemOf(key), names, receipt, { isSold, isAverage });
}

/** `TOO_MANY` for these goods: a debit note entered first would stop the bill. */
const TOO_MANY_AT_PRICE =
  "If the quantity or the price isn't what the supplier's bill says, correct it. If these goods are billed already, discard the draft. If a debit note took goods off an earlier bill, or the supplier billed more than came in, don't post it for less: ask the supplier or the accountant";

/** Those of `notes` that have these goods. */
async function notesWith(
  fyo: Fyo,
  notes: string[],
  key: string,
  account: string
): Promise<string[]> {
  const its: string[] = [];
  for (const name of notes)
    if ((await unitsIn(fyo, [name], type, account)).has(key)) its.push(name);
  return its;
}

/**
 * Issue 371: why a draft can't be a further bill of its receipt, for goods that
 * the receipt has at several prices or some of them for free, where bills put
 * VAT or a discount on the goods. Null when it can.
 *
 * It is for no more units at a price than no bill was for yet: the others don't
 * wait for this bill. Those that a debit note took off don't count again.
 *
 * Asked for a new draft, a changed one, its approval and its posting; never of
 * what posted already.
 */
export function furtherBillProblem(
  ...args: Parameters<typeof whyNotFurther>
): ReturnType<typeof whyNotFurther> {
  return inOneRead(args[0], () => whyNotFurther(...args));
}

async function whyNotFurther(
  fyo: Fyo,
  invoice: Invoice
): Promise<string | null> {
  const receipt = invoice.backReference;
  const account = receivedNotBilledAccount(fyo);
  if (invoice.schemaName !== type || invoice.returnAgainst) return null;
  if (!receipt || !account || !isVietnamCompany(fyo)) return null;
  const { bills, notes } = await documentsOf(fyo, receipt, invoice.name);
  if (!bills.length) return null;
  const several = await severalPrices(fyo, receipt);
  const mine = (invoice.items ?? []).filter((l) => l.account === account);
  const keys = [...new Set(mine.map(keyOf))].filter((k) => several.has(k));
  if (!keys.length) return null;
  const date = vatDayOf(invoice) ?? '';
  const billed = await unitsIn(fyo, bills, type, account);
  const all = [invoice, ...(await billsOf(fyo, bills))];
  for (const key of keys) {
    if (!billed.has(key) || !(await putsOnGoods(fyo, all, key, date))) continue;
    const item = itemOf(key);
    const its = await notesWith(fyo, notes, key, account);
    const untold = await whyUntold(fyo, receipt, key, { bills, notes: its });
    if (untold) return untold;
    const why = (await askedAtPrices(invoice, receipt, key)).map((at) => {
      const over = at.find((x) => units(x.asked) > units(x.came - x.billed));
      if (!over?.asked) return null;
      if (its.length) return besideNote(item, its, receipt);
      const left = Math.max(0, units(over.came - over.billed));
      const price = fyo.format(fyo.pesa(over.price), 'Currency');
      return `it bills ${units(
        over.asked
      )} of ${item} at ${price}, and ${receipt} has ${left} left to bill at that price: ${
        over.came
      } came in, and ${over.billed} are billed by ${bills.join(
        ', '
      )}. ${TOO_MANY_AT_PRICE}`;
    });
    // Beside a debit note its price has to be one of the receipt's.
    if (!why.length && its.length) return besideNote(item, its, receipt);
    // Where its price fits two ways, one that is right is enough.
    if (why.length && why.every(Boolean)) return why[0];
  }
  return null;
}

/** What a new bill of a receipt can be for (`billableAgain`). */
export interface BillableAgain {
  /** Units by item and batch (`item\u0000batch`). */
  units: Map<string, number>;
  /** Issue 355: of those that the receipt has at several prices, by price. */
  at: Map<string, { price: number; told: number; units: number }[]>;
  /** Per item with units open that a new bill can't take: why. */
  refused: string[];
}

/** For a bill that can't be made from its receipt: the goods are in already. */
const WITHOUT =
  "Enter the bill without the receipt and don't receive the goods again; if its VAT can't be deducted, ask the accountant about what stays on goods received, not yet invoiced";

const inStory = (receipt: string, item: string, by: string) =>
  `${item}: ${receipt} is billed in part by ${by}, and Pacioli can't tell from the books which of these goods that was for, so it can't tell which ones this bill is for. ${WITHOUT}`;

const inMixed = (receipt: string, item: string) =>
  `${item}: ${receipt} has bills with VAT or a discount on these goods and bills without, so Pacioli can't tell what a new bill adds to them. ${WITHOUT}`;

/**
 * The items (and batches) for which some of these bills put VAT or a discount
 * on the goods and some nothing. What a note of the one took off can't be told
 * from the other's then, so a new bill's part would go on goods that have it.
 */
async function mixedIn(
  fyo: Fyo,
  bills: string[],
  account: string
): Promise<Set<string>> {
  const out = new Set<string>();
  if (bills.length < 2) return out;
  const seen = new Map<string, boolean>();
  for (const name of bills) {
    const bill = (await fyo.doc.getDoc(type, name)) as Invoice;
    const on = new Set(
      (await receiptLineDiscounts(bill)).map((l) =>
        keyOf(bill.items?.[l.index] ?? {})
      )
    );
    for (const l of bill.items ?? []) {
      if (l.account !== account) continue;
      const key = keyOf(l);
      if (seen.has(key) && seen.get(key) !== on.has(key)) out.add(key);
      seen.set(key, on.has(key));
    }
  }
  return out;
}

/** For a bill of more goods than are left to bill. */
const TOO_MANY =
  "If the quantity isn't what the supplier's bill says, correct it. If a debit note took goods off an earlier bill, enter that note first. If these goods are billed already, discard the draft. If the supplier billed more than came in, don't post it for less: ask the supplier or the accountant";

const atAnother = (receipt: string, item: string) =>
  `${item}: a debit note took off some of ${receipt}, others were never billed, and this bill is for both at another VAT or discount than the first bill's. ${WITHOUT}`;

/** `notes`: those to cancel first; none: that wouldn't put it right. */
const ofSeveral = (receipt: string, item: string, notes: string[]) =>
  `${item}: debit notes took some of these goods off ${receipt}'s bills, and they don't all have the same VAT or discount, so Pacioli can't tell which ones this bill is for. ${
    notes.length
      ? `Cancel ${notes.join(
          ', '
        )}, post this bill, then enter the debit notes again with the same dates and numbers. If they can't be cancelled: ${WITHOUT}`
      : WITHOUT
  }`;

/**
 * The units of `receipt`, billed before, that a new bill can be for: those no
 * bill was for yet (issue 346), and those a posted debit note took off; less
 * those that went back. None outside a Vietnam company that keeps goods
 * received, not yet invoiced.
 *
 * For goods at several prices by price (issue 355), where the bills tell.
 */
export function billableAgain(
  ...args: Parameters<typeof whatAgain>
): ReturnType<typeof whatAgain> {
  return inOneRead(args[0], () => whatAgain(...args));
}

async function whatAgain(fyo: Fyo, receipt: string): Promise<BillableAgain> {
  const out: BillableAgain = { units: new Map(), at: new Map(), refused: [] };
  const several = await severalPrices(fyo, receipt);
  const account = receivedNotBilledAccount(fyo);
  if (!account) return out;
  const open = await openUnits(fyo, receipt, account);
  const { bills, notes } = await documentsOf(fyo, receipt);
  const noted = await unitsIn(fyo, notes, type, account);
  const mixed = await mixedIn(fyo, bills, account);
  const posted = await billsOf(fyo, bills);
  const today = await companyToday(fyo);
  for (const [key, s] of await receiptBilling(fyo, receipt, EVERY_DAY)) {
    const n = open.get(key) ?? 0;
    if (!(n > 0)) continue;
    if (noted.has(key) && (mixed.has(key) || n > units(s.unbilled + s.noted))) {
      out.refused.push(inMixed(receipt, itemOf(key)));
      continue;
    }
    if (!several.has(key)) {
      out.units.set(key, n);
      continue;
    }
    const isNoted =
      noted.has(key) && (await putsOnGoods(fyo, posted, key, today));
    const its = isNoted ? await notesWith(fyo, notes, key, account) : [];
    const untold = await whyUntold(fyo, receipt, key, { bills, notes: its });
    if (untold) {
      out.refused.push(untold);
      continue;
    }
    const all = await openAtPrices(fyo, receipt, key);
    // Those that a debit note took off a bill aren't billed again.
    const at = all?.map(({ price, told, units: n, never }) => ({
      price,
      told,
      units: Math.max(0, isNoted ? Math.min(n, never) : n),
    }));
    if (isNoted && (!at || all!.some((x, i) => x.units > at[i].units)))
      out.refused.push(besideNote(itemOf(key), its, receipt));
    if (isNoted && !at?.some((x) => x.units)) continue;
    const sum = units((at ?? []).reduce((a, x) => a + x.units, 0));
    if (!at || !sum || sum > n) {
      out.refused.push(
        `${itemOf(
          key
        )}: ${receipt} has it at more than one price, and its bills don't say at which of them the rest is. ${WITHOUT}`
      );
      continue;
    }
    out.units.set(key, sum);
    out.at.set(key, at);
  }
  return out;
}

/**
 * Whether some of a receipt's units, but for those sent back, are in stock and
 * some have left its place.
 */
async function isPartGone(
  fyo: Fyo,
  receipt: string,
  key: string,
  received: number
): Promise<boolean> {
  const here = (
    await receiptLotsLeft(
      fyo,
      [itemOf(key)],
      sourceOf(ModelNameEnum.PurchaseReceipt, receipt)
    )
  )
    .filter((x) => keyOf(x) === key)
    .reduce((a, x) => a + x.left, 0);
  if (!(units(here) > 0)) return false;
  const returns = await returnsOf(fyo, receipt);
  const back = returns.length
    ? (
        (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceiptItem, {
          fields: ['item', 'batch', 'quantity'],
          filters: { parent: ['in', returns] },
        })) as { item: string; batch: string | null; quantity: number }[]
      )
        .filter((l) => keyOf(l) === key)
        .reduce((a, l) => a + Math.abs(Number(l.quantity ?? 0)), 0)
    : 0;
  return units(here) < units(received - back);
}

/** The drafts of debit notes against `bills`. */
export async function draftNotesOf(
  fyo: Fyo,
  bills: string[]
): Promise<string[]> {
  if (!bills.length) return [];
  return (
    (await fyo.db.getAllRaw(type, {
      fields: ['name'],
      filters: {
        returnAgainst: ['in', bills],
        submitted: false,
        cancelled: false,
      },
    })) as { name: string }[]
  ).map((n) => n.name);
}

/**
 * Per item and batch, the units of `receipt` that no bill is for now: those
 * that came in, less those sent back, less those billed but for what debit
 * notes took off. Counted from the documents: `receiptBilling` works out what
 * a unit cost, and there a note on a bill without VAT looks like goods sent
 * back once another bill of the receipt had VAT. `except`: the one that asks.
 */
export async function openUnits(
  fyo: Fyo,
  receipt: string,
  account: string,
  except?: string
): Promise<Map<string, number>> {
  const { units: all } = await unitsOfReceipt(fyo, receipt, account, except);
  return new Map([...all].map(([key, x]) => [key, x.left]));
}

/** Units of a receipt's goods: `left` are those that no bill is for now. */
export interface UnitsOfReceipt {
  came: number;
  back: number;
  /** On bills, less what debit notes took off. */
  billed: number;
  left: number;
}

/** A receipt's units by item and batch, and its other standing bills. */
export async function unitsOfReceipt(
  fyo: Fyo,
  receipt: string,
  account: string,
  except?: string
): Promise<{ units: Map<string, UnitsOfReceipt>; bills: string[] }> {
  const { bills, notes } = await documentsOf(fyo, receipt, except);
  const returns = await returnsOf(fyo, receipt);
  const came = await unitsIn(fyo, [receipt], ModelNameEnum.PurchaseReceipt);
  const back = await unitsIn(fyo, returns, ModelNameEnum.PurchaseReceipt);
  const billed = await unitsIn(fyo, bills, type, account);
  const noted = await unitsIn(fyo, notes, type, account);
  const out = new Map<string, UnitsOfReceipt>();
  for (const [key, n] of came) {
    const gone = back.get(key) ?? 0;
    const kept = Math.max(0, (billed.get(key) ?? 0) - (noted.get(key) ?? 0));
    out.set(key, {
      came: n,
      back: gone,
      billed: units(kept),
      left: Math.max(0, units(n - gone - kept)),
    });
  }
  return { units: out, bills };
}

/** The goods returns of a receipt. */
const returnsOf = async (fyo: Fyo, receipt: string) =>
  (
    (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceipt, {
      fields: ['name'],
      filters: { returnAgainst: receipt, ...standing },
    })) as { name: string }[]
  ).map((r) => r.name);

/** Units by item and batch in these documents; `account`: of its lines. */
async function unitsIn(
  fyo: Fyo,
  names: string[],
  schemaName: string,
  account?: string
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!names.length) return out;
  for (const l of (await fyo.db.getAllRaw(`${schemaName}Item`, {
    fields: ['item', 'batch', 'quantity'],
    filters: { parent: ['in', names], ...(account ? { account } : {}) },
  })) as { item: string; batch: string | null; quantity: number }[])
    out.set(
      keyOf(l),
      units((out.get(keyOf(l)) ?? 0) + Math.abs(Number(l.quantity ?? 0)))
    );
  return out;
}

/** Units of a line, and what its VAT and discount put on each. */
interface LinePart {
  units: number;
  part: number;
}

async function linePartsOf(doc: Invoice, key: string): Promise<LinePart[]> {
  const account = receivedNotBilledAccount(doc.fyo);
  const parts = new Map(
    (await receiptLineDiscounts(doc)).map((l) => [
      l.index,
      l.discount.float / l.quantity,
    ])
  );
  return (doc.items ?? []).flatMap((l, i) => {
    const units = Math.abs(Number(l.quantity ?? 0));
    if (l.account !== account || keyOf(l) !== key || !units) return [];
    return [{ units, part: parts.get(i) ?? 0 }];
  });
}

/** Each line is rounded once, as a whole (as noteSwaps.named). */
const isSamePart = (fyo: Fyo, a: LinePart, b: LinePart) =>
  Math.abs(a.part - b.part) <
  10 ** -decimalsOf(fyo) * (1 / a.units + 1 / b.units);

const areApart = (fyo: Fyo, lines: LinePart[]) =>
  lines.some((a) => lines.some((b) => !isSamePart(fyo, a, b)));

/**
 * Why `invoice` can't be another bill of its receipt; null when it can, or is
 * the only one.
 *
 * Its units, on every line: with a debit note of the item, no more than are
 * open now; without one, no more than came in less what was billed before.
 * What went back doesn't count there: a supplier may bill it all, and give a
 * debit note later. Which units they are matters only for lines whose VAT or
 * discount goes on the goods: others clear 3389 at the receipt's price.
 */
export async function anotherBillProblem(
  fyo: Fyo,
  invoice: Invoice
): Promise<string | null> {
  return (await anotherBillProblemOf(fyo, invoice))?.why ?? null;
}

/** The same, with the goods it is about (`item\u0000batch`). */
export function anotherBillProblemOf(
  ...args: Parameters<typeof whyNotAnother>
): ReturnType<typeof whyNotAnother> {
  return inOneRead(args[0], () => whyNotAnother(...args));
}

async function whyNotAnother(
  fyo: Fyo,
  invoice: Invoice
): Promise<{ key: string; why: string } | null> {
  const receipt = invoice.backReference;
  const account = receivedNotBilledAccount(fyo);
  if (invoice.schemaName !== type || invoice.returnAgainst) return null;
  if (!receipt || !account || !isVietnamCompany(fyo)) return null;
  const { bills, notes } = await documentsOf(fyo, receipt, invoice.name);
  if (!bills.length) return null;
  const mine = (invoice.items ?? []).filter((l) => l.account === account);
  const onGoods = new Set(
    (await receiptLineDiscounts(invoice)).map((l) =>
      keyOf(invoice.items?.[l.index] ?? {})
    )
  );
  const billing = await receiptBilling(fyo, receipt, EVERY_DAY, {
    schemaName: type,
    name: invoice.name,
  });
  const open = await openUnits(fyo, receipt, account, invoice.name);
  const billed = await unitsIn(fyo, bills, type, account);
  const noted = await unitsIn(fyo, notes, type, account);
  const mixed = onGoods.size ? await mixedIn(fyo, bills, account) : null;
  const by = bills.join(', ');
  // One replay of the receipt for all lines beside a debit note.
  let events: ReturnType<typeof receiptEvents> | undefined;
  const eventsOf = () =>
    (events ??= receiptEvents(
      fyo,
      receipt,
      [...new Set(mine.map((l) => String(l.item ?? '')))],
      { except: invoice.name, notes: true }
    ));
  const inStoryUnknown = (key: string) =>
    inPartsUnknown(invoice, receipt, [key], async (name) =>
      receiptDiscountParts((await fyo.doc.getDoc(type, name)) as Invoice)
    );
  const notesOf = async (key: string) => {
    const its: string[] = [];
    for (const name of notes)
      if ((await unitsIn(fyo, [name], type, account)).has(key)) its.push(name);
    return its;
  };
  /** Its notes, if all goods that went back did so before the first of them. */
  const toCancel = async (key: string) => {
    const its = await notesOf(key);
    const back: string[] = [];
    for (const name of await returnsOf(fyo, receipt)) {
      const sent = await unitsIn(fyo, [name], ModelNameEnum.PurchaseReceipt);
      if (sent.has(key)) back.push(name);
    }
    const times = await postedAt(fyo, [...its, ...back]);
    const at = (name: string) => times.get(name) ?? '';
    return back.every((b) => its.every((n) => at(b) < at(n))) ? its : [];
  };
  const fifo = valuationMethodOf(fyo) === 'FIFO';
  const byUnitsOf = async (key: string) =>
    isByUnits(invoice, receipt, key, await eventsOf(), billing);
  const isUntold = async (key: string, s: ReceiptBilling, asked: number) => {
    const its = await linePartsOf(invoice, key);
    const off: LinePart[] = [];
    for (const name of await notesOf(key))
      off.push(
        ...(await linePartsOf(
          (await fyo.doc.getDoc(type, name)) as Invoice,
          key
        ))
      );
    if (areApart(fyo, off)) {
      // The books have the average of what they took off, and goods go back at
      // what their own line has: after that it is of none of them.
      const back = await returnsOf(fyo, receipt);
      const sent = await unitsIn(fyo, back, ModelNameEnum.PurchaseReceipt);
      return s.never > 0 || sent.has(key) || !(await byUnitsOf(key));
    }
    return s.never > 0 && asked > s.unbilled && areApart(fyo, its);
  };
  const problemOf = async (key: string): Promise<string | null> => {
    const s = billing.get(key);
    if (!s) return null;
    const item = itemOf(key);
    const asked = units(
      mine
        .filter((l) => keyOf(l) === key)
        .reduce((a, l) => a + Math.abs(Number(l.quantity ?? 0)), 0)
    );
    if (!noted.has(key)) {
      const before = billed.get(key) ?? 0;
      const left = Math.max(0, units(s.received - before));
      // `before` is 0 when the others have no line of it on 3389: then this is
      // its first bill, which isn't counted.
      if (
        onGoods.has(key) &&
        before > 0 &&
        asked <= left &&
        // Issue 330: a sale kept a cancelled bill's VAT. It posts as before.
        !(await keptGoods(invoice, receipt, true)).has(key) &&
        (await inStoryUnknown(key))
      )
        return `it can't post: ${inStory(receipt, item, by)}`;
      if (asked > left && before > 0)
        return `it bills ${asked} of ${item}, and ${receipt} has ${left} left to bill: ${s.received} came in, and ${before} are billed by ${by}. ${TOO_MANY}`;
      return null;
    }
    const n = open.get(key) ?? 0;
    if (asked > n)
      return `it bills ${asked} of ${item}, and ${receipt} has ${n} left that no bill is for (billed before by ${by}). ${TOO_MANY}`;
    if (
      onGoods.has(key) &&
      (mixed?.has(key) || n > units(s.unbilled + s.noted))
    )
      return `it can't post: ${inMixed(receipt, item)}`;
    // Issue 337: which of its lines are for goods that debit notes took off
    // isn't told, nor what those took off each.
    const isApart = fifo && asked > s.never && (await isUntold(key, s, asked));
    if (isApart) {
      const left = units(s.received - (billed.get(key) ?? 0));
      return `it can't post: ${ofSeveral(
        receipt,
        item,
        asked <= left ? await toCancel(key) : []
      )}`;
    }
    // Issue 348: by the units, where the books tell them.
    const byUnits = onGoods.has(key) && (await byUnitsOf(key));
    if (onGoods.has(key) && s.never > 0 && !byUnits)
      return `it can't post: ${
        (await inStoryUnknown(key))
          ? inStory(receipt, item, by)
          : atAnother(receipt, item)
      }`;
    if (
      onGoods.has(key) &&
      !byUnits &&
      asked < n &&
      s.unbilled > 0 &&
      (await isPartGone(fyo, receipt, key, s.received))
    )
      return `it bills ${asked} of ${item}, and a debit note took off ${n}, and some of the goods are still in stock and some are gone, so Pacioli can't tell which ones this bill is for. Bill all ${n} only if the supplier's bill is for ${n}. If it is for ${asked}, enter it without the receipt, don't receive the goods again, and ask the accountant about what stays on goods received, not yet invoiced`;
    return null;
  };
  for (const key of new Set(mine.map(keyOf))) {
    const why = await problemOf(key);
    if (why) return { key, why };
  }
  return null;
}

/**
 * Issue 364: of a receipt's units that no bill is for now, how many never were
 * on one, by item and batch: the least and the most. A bill after a debit note
 * doesn't say which of the two its units were. `except`: the bill that asks.
 */
export async function neverBilled(
  fyo: Fyo,
  receipt: string,
  except?: string
): Promise<Map<string, { open: number; least: number; most: number }>> {
  const account = receivedNotBilledAccount(fyo);
  const out = new Map<string, { open: number; least: number; most: number }>();
  if (!account) return out;
  const { bills, notes } = await documentsOf(fyo, receipt, except);
  const returns = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceipt, {
    fields: ['name', 'backReference'],
    filters: { returnAgainst: receipt, ...standing },
  })) as { name: string; backReference: string | null }[];
  const came = await unitsIn(fyo, [receipt], ModelNameEnum.PurchaseReceipt);
  const back = await unitsIn(
    fyo,
    returns
      .filter((r) => !notes.includes(r.backReference ?? ''))
      .map((r) => r.name),
    ModelNameEnum.PurchaseReceipt
  );
  const open = await openUnits(fyo, receipt, account, except);
  const times = await postedAt(fyo, [...bills, ...notes]);
  const inOrder = [...bills, ...notes].sort((a, b) =>
    (times.get(a) ?? '') < (times.get(b) ?? '') ? -1 : 1
  );
  const has = new Map<string, Map<string, number>>();
  for (const name of inOrder)
    has.set(name, await unitsIn(fyo, [name], type, account));
  for (const [key, n] of came) {
    // `free`: on no bill at that time, those a note took off too.
    let [free, least, most] = [n, n, n];
    for (const name of inOrder) {
      const its = has.get(name)!.get(key) ?? 0;
      free = units(notes.includes(name) ? free + its : Math.max(0, free - its));
      if (notes.includes(name)) continue;
      // It took none of those that a note took off, or as many as it could.
      least = Math.max(0, units(least - its));
      most = Math.min(most, free);
    }
    const left = open.get(key) ?? 0;
    const gone = back.get(key) ?? 0;
    out.set(key, {
      open: left,
      least: Math.min(left, Math.max(0, units(least - gone))),
      most: Math.min(left, Math.max(0, units(most - gone))),
    });
  }
  return out;
}

/** Issue 343: what a bill bills again. */
export interface BilledAgain {
  receipt: string;
  units: { item: string; quantity: number }[];
  /** The debit notes that took these units off, the oldest first. */
  notes: string[];
  /** Bills after such a note, before this one. */
  before: string[];
}

/** What `invoice` bills again from its receipt; null when nothing. */
export async function billedAgainBy(
  invoice: Invoice
): Promise<BilledAgain | null> {
  const { fyo } = invoice;
  const receipt = invoice.backReference;
  const account = receivedNotBilledAccount(fyo);
  if (invoice.schemaName !== type || invoice.returnAgainst) return null;
  if (!receipt || !account || !isVietnamCompany(fyo)) return null;
  const { bills, notes } = await documentsOf(fyo, receipt, invoice.name);
  if (!notes.length) return null;
  const mine = (invoice.items ?? []).filter((l) => l.account === account);
  const its = new Set(mine.map(keyOf));
  const names = [...bills, ...notes];
  const having = new Set(
    (
      (await fyo.db.getAllRaw(`${type}Item`, {
        fields: ['parent', 'item', 'batch'],
        filters: { parent: ['in', names], account },
      })) as { parent: string; item: string; batch: string | null }[]
    )
      .filter((l) => its.has(keyOf(l)))
      .map((l) => l.parent)
  );
  const times = await postedAt(fyo, [...names, invoice.name ?? '']);
  const at = (name: string) => times.get(name) ?? '';
  const own = invoice.submitted ? at(invoice.name!) : '';
  const earlier = (list: string[]) =>
    list
      .filter((n) => having.has(n) && (!own || at(n) < own))
      .sort((a, b) => (at(a) < at(b) ? -1 : 1));
  const off = earlier(notes);
  if (!off.length) return null;
  const quantities = new Map<string, number>();
  for (const l of mine) {
    const item = String(l.item ?? '');
    quantities.set(
      item,
      units((quantities.get(item) ?? 0) + Number(l.quantity ?? 0))
    );
  }
  return {
    receipt,
    units: [...quantities].map(([item, quantity]) => ({ item, quantity })),
    notes: off,
    before: earlier(bills).filter((b) => at(b) > at(off[0])),
  };
}
