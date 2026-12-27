/**
 * Issue 413: credit and debit notes whose stored total Frappe Books worked out
 * wrongly. Nothing here changes a document: it says what a stored total is.
 *
 * Two of its formulas were wrong for a note:
 * - v0.29 to v0.31 turned the sign round once for each tax, so with two taxes
 *   the total is the wrong way round, and took a fixed amount off by adding it;
 * - v0.32 to v0.37 gave a line's own discount and the invoice's the opposite
 *   signs, so they cancel each other out in part. Before tax they also took
 *   the invoice's percentage from a line's discount in place of its rest.
 *
 * A total is only called wrong where one of the two gives it, to the cent, from
 * the note's own goods, taxes and discounts, and the right sum is another.
 */
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import type { InvoiceItem } from 'models/baseModels/InvoiceItem/InvoiceItem';
import { postedHere } from 'models/baseModels/Invoice/unclearInvoice';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';

/** Amounts are in the note's currency; every one but `right` is positive. */
export type NoteTotal =
  | { kind: 'right' }
  /** One of the two gives it. `right` is signed as a note's is: below zero. */
  | {
      kind: 'wrong';
      right: Money;
      /** The paper gave more than is right: that is the owner's to decide. */
      gaveTooMuch: boolean;
    }
  /**
   * v0.32 to v0.37, where the invoice took too little off as well: `diff` over
   * the note's share of what it charged, `invoiceShort` that it took too little.
   */
  | { kind: 'discountsCancel'; diff: Money; invoiceShort: Money }
  /** Neither its sum nor a known fault gives the total. */
  | { kind: 'unproven'; right: Money };

/** What the total of the posted note is; null where this can't say. */
export async function noteTotal(note: Invoice): Promise<NoteTotal | null> {
  if (
    !note.isReturn ||
    note.redeemLoyaltyPoints ||
    (note.schemaName !== ModelNameEnum.SalesInvoice &&
      note.schemaName !== ModelNameEnum.PurchaseInvoice) ||
    note.minorUnitDecimals === undefined
  )
    return null;

  const total = note.grandTotal ?? note.fyo.pesa(0);
  const near = (amount: Money) => amount.sub(total).abs().lt(note.minorUnit);
  const read = await readingsOf(note);
  const rights = read.map(rightTotal);
  if (rights.some(near)) return { kind: 'right' };

  const off = (amount: Money) => amount.sub(total).abs();
  const unproven: NoteTotal = {
    kind: 'unproven',
    right: rights.reduce((a, b) => (off(b).lt(off(a)) ? b : a)),
  };
  // What was posted here never had these formulas.
  if (await postedHere(note)) return unproven;
  // A tax that lowers the invoice was added on the invoice too.
  if (note.taxes?.some(({ amount }) => amount?.isPositive())) return unproven;

  for (const [i, sums] of read.entries())
    if (!sums.perUnit && near(totalTo031(sums)))
      return {
        kind: 'wrong',
        right: rights[i],
        gaveTooMuch: total.lt(rights[i]),
      };

  for (const [i, sums] of read.entries())
    if (sums.perUnit && near(totalFrom032(sums)))
      return (
        (await besideShortInvoice(note, sums, total)) ?? {
          kind: 'wrong',
          right: rights[i],
          gaveTooMuch: total.lt(rights[i]),
        }
      );
  return unproven;
}

/**
 * The right total of a note whose own is proven wrong, or null. Not where its
 * paper gave more than is right: that total stands until the owner says.
 */
export async function totalToMend(note: Invoice): Promise<Money | null> {
  const its = await noteTotal(note);
  return its?.kind === 'wrong' && !its.gaveTooMuch ? its.right : null;
}

/** A document's goods, taxes and discounts, as signed on it. */
interface Sums {
  /** A fixed discount on a line is for each unit since v0.32. */
  perUnit: boolean;
  net: Money;
  taxes: Money[];
  afterTax: boolean;
  lines: Line[];
  /** The invoice's own discount: a percentage, or a fixed amount. */
  percent: number;
  fixed: Money | null;
}

interface Line {
  amount: Money;
  /** The amount, with its tax. */
  taxed: Money;
  percent: number;
  /** A fixed discount: of the whole line, with the sign its quantity has. */
  fixed: Money | null;
}

/**
 * The ways its discounts can be meant: per line or per unit, and none where
 * discounts were off when it was posted.
 */
async function readingsOf(doc: Invoice): Promise<Sums[]> {
  const none = doc.fyo.pesa(0);
  const lines: { item: InvoiceItem; amount: Money; taxed: Money }[] = [];
  for (const item of (doc.items ?? []) as InvoiceItem[]) {
    const amount = item.amount ?? none;
    const rate = doc.discountAfterTax ? await item.getTotalTaxRate() : 0;
    lines.push({ item, amount, taxed: amount.mul(1 + rate / 100) });
  }

  const read = (perUnit: boolean, on: boolean): Sums => ({
    perUnit,
    net: doc.netTotal ?? none,
    taxes: (doc.taxes ?? []).map(({ amount }) => amount ?? none),
    afterTax: !!doc.discountAfterTax,
    lines: lines.map(({ item, amount, taxed }) => {
      const fixed = item.itemDiscountAmount ?? none;
      return {
        amount,
        taxed,
        percent: on ? item.itemDiscountPercent ?? 0 : 0,
        fixed: !item.setItemDiscountAmount
          ? null
          : !on
          ? none
          : perUnit
          ? fixed.mul(item.quantity ?? 0)
          : amount.isNegative()
          ? fixed.abs().neg()
          : fixed.abs(),
      };
    }),
    percent: on ? doc.discountPercent ?? 0 : 0,
    fixed: !doc.setDiscountAmount
      ? null
      : on
      ? (doc.discountAmount ?? none).abs()
      : none,
  });
  return [
    read(false, true),
    read(true, true),
    read(false, false),
    read(true, false),
  ];
}

const sum = (none: Money, amounts: Money[]) =>
  amounts.reduce((a, b) => a.add(b), none);

/** What a line's own discount takes off, as a positive amount. */
function lineOff({ afterTax }: Sums, line: Line): Money {
  if (line.fixed) return line.fixed.abs();
  return (afterTax ? line.taxed : line.amount).abs().percent(line.percent);
}

/** What the invoice's percentage is taken from, as a positive amount. */
function rest(sums: Sums): Money {
  return sum(
    sums.net.sub(sums.net),
    sums.lines.map((line) =>
      sums.afterTax
        ? line.taxed.abs()
        : line.amount.abs().sub(lineOff(sums, line))
    )
  );
}

/** Its goods and taxes less its own discount, below zero. */
function rightTotal(sums: Sums): Money {
  const off = sum(
    sums.fixed ?? rest(sums).percent(sums.percent),
    sums.lines.map((line) => lineOff(sums, line))
  );
  return sum(sums.net.abs().neg(), sums.taxes).add(off);
}

/** v0.29 to v0.31 (Invoice.getGrandTotal there), for a return. */
function totalTo031(sums: Sums): Money {
  const none = sums.net.sub(sums.net);
  const lines = sum(
    none,
    sums.lines.map((line) => lineOff(sums, line))
  );
  // Below zero but for a fixed amount: it was stored as it was typed.
  const whole = sums.fixed ?? rest031(sums).percent(sums.percent);
  const off = whole.sub(lines);
  if (!sums.taxes.length) return sums.net.sub(off);
  return sums.taxes
    .reduce((a, tax) => a.add(tax.abs()).neg(), sums.net.abs())
    .sub(off);
}

/**
 * The base of its percentage: a fixed discount on a line was taken off a line
 * that is below zero, which made it larger.
 */
function rest031(sums: Sums): Money {
  return sum(
    sums.net.sub(sums.net),
    sums.lines.map((line) =>
      sums.afterTax
        ? line.taxed
        : line.fixed
        ? line.amount.sub(line.fixed.abs())
        : line.amount.mul(1 - line.percent / 100)
    )
  );
}

/** v0.32 to v0.37, for a return. */
function totalFrom032(sums: Sums): Money {
  const none = sums.net.sub(sums.net);
  const lines = sum(
    none,
    sums.lines.map((line) => {
      const off = lineOff(sums, line);
      return line.fixed || !sums.afterTax ? off : off.neg();
    })
  );
  const off = lines.add(sums.fixed ?? percentFrom032(sums).neg());
  return sum(
    sums.net.abs(),
    sums.taxes.map((tax) => tax.abs())
  )
    .neg()
    .sub(off.isPositive() ? off.neg() : off);
}

/** What v0.32 to v0.37 took off for the invoice's percentage. */
function percentFrom032(sums: Sums): Money {
  return sum(
    sums.net.sub(sums.net),
    sums.lines.map((line) => {
      if (sums.afterTax) return line.taxed.abs();
      if (line.fixed) return line.amount.abs().sub(line.fixed.abs());
      return line.percent > 0 ? lineOff(sums, line) : line.amount.abs();
    })
  ).percent(sums.percent);
}

/**
 * Where its invoice took less off than its percentages give: the note against
 * its share of the discount that the invoice did give (finance-architect: a
 * note gives back its share of what was charged). Null where it's right.
 */
async function besideShortInvoice(
  note: Invoice,
  sums: Sums,
  total: Money
): Promise<NoteTotal | null> {
  const original = (
    note.returnAgainst ? await copyOf(note, note.returnAgainst) : null
  ) as Invoice | null;
  if (!original) return null;
  const its = (await readingsOf(original))[1];
  if (its.fixed) return null;
  const base = rest(its);
  const given = percentFrom032(its);
  const invoiceShort = base.percent(its.percent).sub(given);
  if (invoiceShort.lt(note.minorUnit)) return null;
  const share = given.mul(rest(sums).float / base.float);
  const right = sum(
    sums.net.abs(),
    sums.taxes.map((tax) => tax.abs())
  ).sub(
    sum(
      share,
      sums.lines.map((line) => lineOff(sums, line))
    )
  );
  const diff = total.abs().sub(right);
  // Under a cent, or the other way: nothing is named.
  return diff.lt(note.minorUnit)
    ? { kind: 'right' }
    : { kind: 'discountsCancel', diff, invoiceShort };
}

/** The invoice outside the cache, so that nothing keeps what is read here. */
async function copyOf(note: Invoice, name: string): Promise<Invoice | null> {
  if (!(await note.fyo.db.exists(note.schemaName, name))) return null;
  const doc = note.fyo.doc.getNewDoc(
    note.schemaName,
    { name },
    false
  ) as Invoice;
  await doc.load();
  return doc;
}
