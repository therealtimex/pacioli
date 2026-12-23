/**
 * Issues 191 and 229: a tax held until payment. A tax template row with a
 * payment account posts the invoice's tax on its own account (held), and
 * each settlement of the invoice moves its part to the payment account:
 * a Payment by its tax rows (Payment.getTaxSummary), a journal entry by
 * generated lines (JournalEntry/heldTaxLines.ts).
 *
 * What a settlement moves, per (payment account, tax account), is its part
 * of the tax the invoice posted (`heldTaxMovesOf`), counted cumulatively
 * over every settlement of the invoice, payments and journal entries alike,
 * posted and pending in a batch (`heldTaxParts`), as core-task r7 did for
 * payments:
 *
 *   round(tax × settled after / total) − round(tax × settled before / total)
 *
 * That adds up to the tax exactly while no settlement in the middle is
 * cancelled. So the last settlement (the invoice then settled in full)
 * takes what is left instead: the tax less what the invoice's live
 * settlements moved, read from their rows (issue 229, lead L-2). A
 * payment's tax rows name their invoice (`heldTaxOf`), and so do an entry's
 * generated lines. The holding account then ends at exactly 0 though a
 * settlement was cancelled meanwhile.
 *
 * Not for an invoice with a live return, nor for a return itself: a credit
 * note takes its own tax off the holding account, and the part of it
 * applied to the invoice isn't a row of either. They keep the share. So
 * does an invoice that a payment posted before its tax rows named their
 * invoice settles together with other invoices: what it moved for this
 * one isn't known. One that settles this invoice alone counts whole.

 * "Settled" is in the invoice's currency: a foreign-currency invoice's
 * position (foreignInvoicePosition), else its company-currency total less
 * its outstanding amount, plus the settlements pending before this one in
 * a batch. The tax moves at the invoice's rate: it is the posted amount
 * that moves, so no exchange difference arises on it.
 */
import { inBooks } from './bookRate';
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { getCurrencyMinorUnit, roundHalfAwayFromZero } from 'utils/currency';
import {
  pendingHeldOf,
  pendingSettlements,
} from '../JournalEntry/foreignCurrency';
import type { Invoice } from './Invoice';
import { foreignBaseAmounts, foreignInvoicePosition } from './foreignInvoice';
import { vatInCostOf } from './vatInCost';

export type HeldTaxMove = {
  payment_account: string;
  account: string;
  rate: number;
  amount: Money;
};

/** `amount` rounded half away from zero to the company currency's minor unit. */
export function roundToCompanyMinorUnit(fyo: Fyo, amount: Money): Money {
  const currency = fyo.singles.SystemSettings?.currency;
  const decimals = getCurrencyMinorUnit(currency)?.decimals;
  return decimals === undefined
    ? amount
    : roundHalfAwayFromZero(amount, decimals);
}

/**
 * Issue 299: a target's own tax among an account's items, `part`, with its
 * share of what rounding left between the items (`whole`) and what was posted
 * (`held`), by the items' `size` (the sum without their signs). For items of
 * one sign that is `held` split in proportion. With a charge below zero beside
 * a tax, `whole` can be nothing or next to it, and a proportion of it nothing
 * or many times the tax.
 */
export function ownPartOfHeld(
  held: Money,
  whole: Money,
  part: Money,
  size: Money
): Money {
  if (size.isZero()) return size;
  return whole.abs().eq(size)
    ? held.mul(part).div(whole)
    : part.add(held.sub(whole).mul(part.abs()).div(size));
}

/**
 * Issue 191: what settling `refDoc` in full moves, per (payment account,
 * tax account): the tax the invoice posted on that account, its rows as
 * its posting credits them (in the company currency), not the template's
 * items summed and rounded again. The two differ when a row was adjusted:
 * a stated VAT and its foreign basis, a completed return's remainder, or
 * a Vietnam company's one row per rate, each rounded (8% and 10% on one
 * account). Pacioli (tools #8) had moved the items' sum, rounded once
 * (upstream: unrounded), so a cent or a dong could stay on the account.
 *
 * An account whose items go to more than one place (some to a payment
 * account and some staying, or to two payment accounts) has its posted
 * tax split in proportion to its items' amounts, rounded; when all of it
 * moves, the last part takes the rest, so the parts are what was posted.
 *
 * `own`, for what only reads the invoice's tax, such as the VAT return: each
 * part as `ownPartOfHeld` has it. A settlement doesn't use it.
 */
export async function heldTaxMovesOf(
  fyo: Fyo,
  refDoc: Invoice,
  own = false
): Promise<HeldTaxMove[]> {
  const zero = fyo.pesa(0);
  const items = new Map<string, Map<string, { rate: number; amount: Money }>>();
  for (const {
    details,
    taxAmount,
    exchangeRate,
  } of await refDoc.getTaxItems()) {
    const byTarget =
      items.get(details.account) ??
      new Map<string, { rate: number; amount: Money }>();
    items.set(details.account, byTarget);
    const target = details.payment_account || '';
    const entry = byTarget.get(target) ?? {
      rate: details.rate,
      amount: zero,
    };
    entry.amount = entry.amount.add(inBooks(taxAmount, exchangeRate ?? 1));
    byTarget.set(target, entry);
  }

  const fx = refDoc.isMultiCurrency ? foreignBaseAmounts(refDoc) : null;
  const posted = new Map<string, Money>();
  for (const [j, row] of (refDoc.taxes ?? []).entries()) {
    const amount = fx ? fx.taxes[j] : row.amount;
    if (!row.account || !amount) {
      continue;
    }
    posted.set(row.account, (posted.get(row.account) ?? zero).add(amount));
  }

  // Issue 287: what is in the cost of the bill's lines was never held.
  const cost = (await vatInCostOf(refDoc))?.rows ?? new Set<number>();
  const inCost = new Set([...cost].map((j) => refDoc.taxes![j].account));

  const moves: HeldTaxMove[] = [];
  for (const [account, byTarget] of items) {
    const targets = [...byTarget.keys()].filter(Boolean);
    if (!targets.length || inCost.has(account)) {
      continue;
    }

    const held = posted.get(account) ?? zero;
    const whole = [...byTarget.values()].reduce(
      (sum, e) => sum.add(e.amount),
      zero
    );
    const size = [...byTarget.values()].reduce(
      (sum, e) => sum.add(e.amount.abs()),
      zero
    );
    const allMove = !byTarget.has('');
    let left = held;
    for (const [i, payment_account] of targets.entries()) {
      const { rate, amount: part } = byTarget.get(payment_account)!;
      const amount =
        allMove && i === targets.length - 1
          ? left
          : own
          ? roundToCompanyMinorUnit(fyo, ownPartOfHeld(held, whole, part, size))
          : whole.isZero()
          ? zero
          : roundToCompanyMinorUnit(fyo, held.mul(part).div(whole));
      left = left.sub(amount);
      moves.push({ payment_account, account, rate, amount });
    }
  }

  return moves;
}

/** The settling document, left out of what the invoice's settlements moved. */
export type SettlingDoc = { schemaName: string; name?: string | null };

const pairKey = (paymentAccount: string, account: string) =>
  `${paymentAccount}\u0000${account}`;

type Row = Record<string, unknown>;

function money(fyo: Fyo, value: unknown): Money {
  return fyo.pesa(
    value === null || value === undefined || value === '' ? 0 : String(value)
  );
}

const isSelf = (self: SettlingDoc, schemaName: string, name: unknown) =>
  !!self.name && self.schemaName === schemaName && self.name === name;

/**
 * What the invoice's live settlements other than `self` moved, per
 * (payment account, tax account), posted and pending in a batch; null when
 * a payment posted before issue 229 settles it with other invoices, so its
 * part isn't known.
 */
export async function heldTaxMoved(
  fyo: Fyo,
  invoice: { schemaName: string; name: string },
  self: SettlingDoc
): Promise<Map<string, Money> | null> {
  const moved = new Map<string, Money>();
  const add = (paymentAccount: string, account: string, amount: Money) => {
    const key = pairKey(paymentAccount, account);
    moved.set(key, (moved.get(key) ?? fyo.pesa(0)).add(amount));
  };

  // Payments: their tax rows, by the invoice each names.
  const settling = (await fyo.db.getAllRaw(ModelNameEnum.PaymentFor, {
    fields: ['parent'],
    filters: {
      referenceType: invoice.schemaName,
      referenceName: invoice.name,
    },
  })) as Row[];
  const parents = [...new Set(settling.map((r) => String(r.parent)))].filter(
    (p) => !isSelf(self, ModelNameEnum.Payment, p)
  );
  const live = parents.length
    ? ((await fyo.db.getAllRaw(ModelNameEnum.Payment, {
        fields: ['name'],
        filters: { name: ['in', parents], submitted: true, cancelled: false },
      })) as Row[])
    : [];
  if (live.length) {
    const names = live.map((r) => String(r.name));
    const rows = (await fyo.db.getAllRaw(ModelNameEnum.TaxSummary, {
      fields: [
        'parent',
        'account',
        'from_account',
        'amount',
        'heldTaxOfType',
        'heldTaxOf',
      ],
      filters: {
        parent: ['in', names],
        parentSchemaName: ModelNameEnum.Payment,
      },
    })) as Row[];
    const fors = (await fyo.db.getAllRaw(ModelNameEnum.PaymentFor, {
      fields: ['parent', 'referenceType', 'referenceName'],
      filters: { parent: ['in', names] },
    })) as Row[];
    for (const name of names) {
      const own = rows.filter((r) => r.parent === name);
      const named = own.some((r) => r.heldTaxOf);
      for (const r of own) {
        if (named) {
          if (
            r.heldTaxOfType !== invoice.schemaName ||
            r.heldTaxOf !== invoice.name
          ) {
            continue;
          }
        } else {
          // Posted before its rows named their invoice: whole if this
          // invoice is all it settles, else not known.
          const settles = new Set(
            fors
              .filter((f) => f.parent === name)
              .map(
                (f) => `${String(f.referenceType)}:${String(f.referenceName)}`
              )
          );
          if (settles.size !== 1) {
            return null;
          }
        }
        add(String(r.account), String(r.from_account), money(fyo, r.amount));
      }
    }
  }

  // Journal entries: their generated lines, on the payment account's side.
  const lines = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: ['parent', 'account', 'debit', 'credit', 'heldTaxFrom'],
    filters: { heldTaxOfType: invoice.schemaName, heldTaxOf: invoice.name },
  })) as Row[];
  const entries = [
    ...new Set(
      lines
        .map((l) => String(l.parent))
        .filter((p) => !isSelf(self, ModelNameEnum.JournalEntry, p))
    ),
  ];
  const liveEntries = entries.length
    ? new Set(
        (
          (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
            fields: ['name'],
            filters: {
              name: ['in', entries],
              submitted: true,
              cancelled: false,
            },
          })) as Row[]
        ).map((r) => String(r.name))
      )
    : new Set<string>();
  const sales = invoice.schemaName === ModelNameEnum.SalesInvoice;
  for (const l of lines) {
    if (!liveEntries.has(String(l.parent)) || l.account === l.heldTaxFrom) {
      continue;
    }
    const credit = money(fyo, l.credit).sub(money(fyo, l.debit));
    add(
      String(l.account),
      String(l.heldTaxFrom),
      sales ? credit : credit.neg()
    );
  }

  // Pending in a batch, before this one.
  for (const p of pendingHeldOf(fyo, invoice)) {
    if (p.held && !isSelf(self, p.reference.schemaName, p.reference.name)) {
      add(p.held.payment_account, p.held.account, p.held.amount);
    }
  }

  return moved;
}

/** A return, or an invoice with a live return. */
async function hasReturns(fyo: Fyo, refDoc: Invoice): Promise<boolean> {
  if (refDoc.returnAgainst) {
    return true;
  }
  const notes = (await fyo.db.getAllRaw(refDoc.schemaName, {
    fields: ['name'],
    filters: { returnAgainst: refDoc.name!, submitted: true, cancelled: false },
    limit: 1,
  })) as Row[];
  return notes.length > 0;
}

/**
 * How much of the invoice is settled before `self`, and its total, in the
 * currency the share is counted in: the invoice's own.
 */
export async function settledBefore(
  fyo: Fyo,
  refDoc: Invoice,
  self: SettlingDoc
): Promise<{ total: Money; before: Money }> {
  const zero = fyo.pesa(0);
  const schemaName = refDoc.schemaName;
  const name = refDoc.name!;
  if (refDoc.isMultiCurrency) {
    const total = ((refDoc.grandTotal as Money) ?? zero).abs();
    const position = await foreignInvoicePosition(
      fyo,
      schemaName,
      name,
      self.schemaName === ModelNameEnum.JournalEntry
        ? self.name ?? undefined
        : undefined,
      pendingSettlements(fyo)
    );
    const owed = position ? position.foreign : total;
    const before = total.sub(owed);
    return { total, before: before.isNegative() ? zero : before };
  }

  // Pacioli (core-task r7): the invoice's total less its outstanding, read
  // before this settlement posts. A credit note applied to the invoice
  // counts as settled: the note reverses the tax on that part itself.
  const total = ((refDoc.baseGrandTotal as Money) ?? zero).abs();
  let before = total.sub(((refDoc.outstandingAmount as Money) ?? zero).abs());
  for (const p of pendingHeldOf(fyo, { schemaName, name })) {
    if (p.settled && !isSelf(self, p.reference.schemaName, p.reference.name)) {
      before = before.add(p.settled);
    }
  }
  return { total, before: before.isNegative() ? zero : before };
}

/**
 * What `self` moves of `refDoc`'s held tax as it settles `settled` more of
 * it (in the invoice's currency), per (payment account, tax account), from
 * `moves` (what settling it in full moves: `heldTaxMovesOf`). Zero parts
 * are left out.
 */
export async function heldTaxParts(
  fyo: Fyo,
  refDoc: Invoice,
  moves: HeldTaxMove[],
  settled: Money,
  self: SettlingDoc
): Promise<HeldTaxMove[]> {
  if (!moves.length) {
    return [];
  }

  const zero = fyo.pesa(0);
  const { total, before } = await settledBefore(fyo, refDoc, self);
  let after = before.add(settled.abs());
  if (after.gt(total)) {
    after = total;
  }
  const upTo = (tax: Money, part: Money) =>
    part.isZero() || total.isZero()
      ? zero
      : part.eq(total)
      ? tax
      : roundToCompanyMinorUnit(fyo, tax.mul(part).div(total));

  // The last settlement takes what is left, where that can be read.
  const last = after.eq(total) && !before.eq(total);
  const moved =
    last && !(await hasReturns(fyo, refDoc))
      ? await heldTaxMoved(
          fyo,
          { schemaName: refDoc.schemaName, name: refDoc.name! },
          self
        )
      : null;
  const parts: HeldTaxMove[] = [];
  for (const move of moves) {
    const amount = moved
      ? move.amount.sub(
          moved.get(pairKey(move.payment_account, move.account)) ?? zero
        )
      : upTo(move.amount, after).sub(upTo(move.amount, before));
    if (!amount.isZero()) {
      parts.push({ ...move, amount });
    }
  }
  return parts;
}
