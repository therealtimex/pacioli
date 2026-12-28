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
 * Issue 420: no settlement moves more than still waits, read the same way.
 * Frappe Books moved the whole tax with an invoice's first payment, however
 * small, and didn't round its totals to the currency's smallest unit. So the
 * last settlement is the one that leaves at most half of that unit open.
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
import { calendarDateString } from 'models/posting/postingContent';
import type { QueryFilter } from 'utils/db/types';
import {
  pendingHeldOf,
  pendingSettlements,
} from '../JournalEntry/foreignCurrency';
import { JournalReferenceError } from '../JournalEntry/journalReference';
import type { Invoice } from './Invoice';
import { foreignBaseAmounts, foreignInvoicePosition } from './foreignInvoice';
import { leftBesideOldPayments } from './oldForeignPayments';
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
 * tax split as `ownPartOfHeld` has it, rounded; when all of it moves, the
 * last part takes the rest, so the parts are what was posted.
 *
 * `inProportion`: as versions before issue 353 split it, only to say what
 * they showed.
 */
export async function heldTaxMovesOf(
  fyo: Fyo,
  refDoc: Invoice,
  inProportion = false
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
          : !inProportion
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

export type HeldTaxCorrection = {
  /** The journal entry and its posting date, `YYYY-MM-DD`. */
  name: string;
  date: string;
  invoice: { schemaName: string; name: string };
  payment_account: string;
  account: string;
  /** What it moved to the payment account, as a settlement of the invoice. */
  amount: Money;
};

/**
 * Issue 353: what an entry's lines move of an invoice's held tax, by hand;
 * null when they do anything else. They are on the two accounts of one of the
 * invoice's `moves` alone, come to nothing, and settle no invoice.
 */
export function heldTaxCorrectionOf(
  fyo: Fyo,
  schemaName: string,
  moves: HeldTaxMove[],
  lines: Record<string, unknown>[]
): Pick<HeldTaxCorrection, 'payment_account' | 'account' | 'amount'> | null {
  const credits = new Map<string, Money>();
  for (const l of lines) {
    if (l.referenceType || l.referenceName || l.heldTaxOf) return null;
    const account = String(l.account);
    credits.set(
      account,
      (credits.get(account) ?? fyo.pesa(0))
        .add(money(fyo, l.credit))
        .sub(money(fyo, l.debit))
    );
  }
  const pair = moves.find(
    (m) =>
      m.payment_account !== m.account &&
      credits.has(m.payment_account) &&
      credits.has(m.account)
  );
  if (!pair || credits.size !== 2) return null;
  const credit = credits.get(pair.payment_account)!;
  if (credit.isZero() || !credit.add(credits.get(pair.account)!).isZero())
    return null;
  return {
    payment_account: pair.payment_account,
    account: pair.account,
    amount: schemaName === ModelNameEnum.SalesInvoice ? credit : credit.neg(),
  };
}

const INVOICES = [
  ModelNameEnum.SalesInvoice,
  ModelNameEnum.PurchaseInvoice,
] as string[];

/**
 * Issue 353: the posted journal entries that correct what an invoice's
 * settlements moved of its held tax (`heldTaxCorrectionOf`), each linked to
 * that invoice and no other (issue 231); a link to its payment beside it is
 * fine. The settlement that pays the rest, the VAT return and the month's
 * check all read them here. Also for an invoice with a return, as the ledger
 * keeps the entry; a settlement of it keeps its share and doesn't read the
 * entry (`heldTaxParts`), so nothing is corrected twice. None for a return
 * itself, or for an invoice cancelled, or deleted since.
 */
export async function heldTaxCorrections(
  fyo: Fyo,
  only?: { schemaName: string; name: string }
): Promise<HeldTaxCorrection[]> {
  const linksOf = async (filters: QueryFilter) =>
    (await fyo.db.getAllRaw('JournalEntryLink', {
      fields: ['parent', 'linkedType', 'linkedName'],
      filters: { linkedType: ['in', INVOICES], ...filters },
    })) as Row[];
  const found = await linksOf(only ? { linkedName: only.name } : {});
  const parents = [...new Set(found.map((l) => String(l.parent)))];
  if (!parents.length) return [];
  const linked = new Map<string, Row[]>();
  for (const l of only ? await linksOf({ parent: ['in', parents] }) : found) {
    const of = linked.get(String(l.parent)) ?? [];
    of.push(l);
    linked.set(String(l.parent), of);
  }
  const live = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name', 'date'],
    filters: { name: ['in', parents], submitted: true, cancelled: false },
    orderBy: ['date', 'name'],
    order: 'asc',
  })) as Row[];
  const linesOf = new Map<string, Row[]>();
  for (const l of live.length
    ? ((await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
        fields: [
          'parent',
          'account',
          'debit',
          'credit',
          'referenceType',
          'referenceName',
          'heldTaxOf',
        ],
        filters: { parent: ['in', live.map((e) => String(e.name))] },
      })) as Row[])
    : []) {
    const of = linesOf.get(String(l.parent)) ?? [];
    of.push(l);
    linesOf.set(String(l.parent), of);
  }
  // Read before any invoice loads: one that is deleted since can't be loaded.
  const standing = new Set<string>();
  for (const schemaName of INVOICES) {
    const names = found
      .filter((l) => l.linkedType === schemaName)
      .map((l) => String(l.linkedName));
    if (!names.length) continue;
    for (const r of (await fyo.db.getAllRaw(schemaName, {
      fields: ['name', 'returnAgainst'],
      filters: {
        name: ['in', [...new Set(names)]],
        submitted: true,
        cancelled: false,
      },
    })) as Row[])
      if (!r.returnAgainst) standing.add(`${schemaName}:${String(r.name)}`);
  }
  const out: HeldTaxCorrection[] = [];
  for (const entry of live) {
    const name = String(entry.name);
    const lines = linesOf.get(name) ?? [];
    // Most linked entries do something else: known before any invoice loads.
    if (new Set(lines.map((l) => l.account)).size !== 2) continue;
    const [link, ...more] = linked.get(name) ?? [];
    if (!link || more.length) continue;
    const of = {
      schemaName: String(link.linkedType),
      name: String(link.linkedName),
    };
    if (only && of.schemaName !== only.schemaName) continue;
    if (!standing.has(`${of.schemaName}:${of.name}`)) continue;
    const invoice = (await fyo.doc.getDoc(of.schemaName, of.name)) as Invoice;
    const moves = await heldTaxMovesOf(fyo, invoice);
    if (!moves.length) continue;
    const moved = heldTaxCorrectionOf(fyo, of.schemaName, moves, lines);
    if (moved)
      out.push({
        name,
        date: calendarDateString(entry.date as string) ?? '',
        invoice: of,
        ...moved,
      });
  }
  return out;
}

/** The settling document, left out of what the invoice's settlements moved. */
export type SettlingDoc = { schemaName: string; name?: string | null };

export const heldTaxPairKey = (paymentAccount: string, account: string) =>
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
 * What each old payment moved, by its name: for one reading of many invoices,
 * as each of its invoices needs all of them (`wholeForEach`).
 */
export type OldPaymentsRead = Map<string, Map<string, HeldTaxMove[]> | null>;

/**
 * Issue 420: what a payment moved for each of its invoices, by
 * `schemaName:name`, that doesn't name them on its tax rows (`own`). Frappe Books moved the whole tax
 * of each invoice of a payment, however little it paid. Pacioli, before its
 * rows named the invoice, moved shares, never more than the whole. So where the
 * rows come to the whole tax of all its invoices, each moved its own whole tax,
 * whoever made it. Null where they don't: then its part isn't known.
 */
async function wholeForEach(
  fyo: Fyo,
  own: Row[],
  settles: Row[]
): Promise<Map<string, HeldTaxMove[]> | null> {
  const left = new Map<string, Money>();
  const less = (paymentAccount: unknown, account: unknown, amount: Money) => {
    const key = heldTaxPairKey(String(paymentAccount), String(account));
    left.set(key, (left.get(key) ?? fyo.pesa(0)).sub(amount));
  };
  const each = new Map<string, HeldTaxMove[]>();
  for (const row of settles) {
    const [schemaName, name] = [
      String(row.referenceType),
      String(row.referenceName),
    ];
    if (!(await fyo.db.exists(schemaName, name))) return null;
    const doc = (await fyo.doc.getDoc(schemaName, name)) as Invoice;
    const moves = await heldTaxMovesOf(fyo, doc);
    for (const move of moves)
      less(move.payment_account, move.account, move.amount);
    const key = `${schemaName}:${name}`;
    each.set(key, [...(each.get(key) ?? []), ...moves]);
  }
  for (const r of own)
    less(r.account, r.from_account, money(fyo, r.amount).neg());
  // An invoice's tax is rounded in the books, and Frappe Books' rows weren't.
  return [...left.values()].every((m) =>
    atMostHalfAUnit(fyo, m.div(settles.length))
  )
    ? each
    : null;
}

/**
 * What the invoice's live settlements other than `self` moved, and the entries
 * that correct them (issue 353), per (payment account, tax account), posted
 * and pending in a batch; `moves` is what settling it in full moves. Null when
 * a payment posted before issue 229 settles it with other invoices, and
 * `wholeForEach` can't tell its part.
 */
export async function heldTaxMoved(
  fyo: Fyo,
  invoice: { schemaName: string; name: string },
  self: SettlingDoc,
  moves: HeldTaxMove[],
  read: OldPaymentsRead = new Map()
): Promise<Map<string, Money> | null> {
  const moved = new Map<string, Money>();
  const add = (paymentAccount: string, account: string, amount: Money) => {
    const key = heldTaxPairKey(paymentAccount, account);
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
            const each = read.has(name)
              ? read.get(name)!
              : await wholeForEach(
                  fyo,
                  own,
                  fors.filter((f) => f.parent === name)
                );
            read.set(name, each);
            if (!each) return null;
            for (const m of each.get(`${invoice.schemaName}:${invoice.name}`) ??
              [])
              add(m.payment_account, m.account, m.amount);
            break;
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

  for (const c of await heldTaxCorrections(fyo, invoice)) {
    if (!isSelf(self, ModelNameEnum.JournalEntry, c.name)) {
      add(c.payment_account, c.account, c.amount);
    }
  }

  // Pending in a batch, before this one.
  for (const p of pendingHeldOf(fyo, invoice)) {
    if (isSelf(self, p.reference.schemaName, p.reference.name)) continue;
    const held = p.linked
      ? heldTaxCorrectionOf(fyo, invoice.schemaName, moves, p.linked)
      : p.held;
    if (held) {
      add(held.payment_account, held.account, held.amount);
    }
  }

  return moved;
}

/**
 * Issue 353: an invoice isn't cancelled while entries that correct its held
 * tax still move something in total: that would stay on the tax account with
 * no invoice. An entry in a locked month is reversed by another linked one.
 */
export async function assertNoHeldTaxCorrection(invoice: Invoice) {
  if (!invoice.name) return;
  const { fyo, schemaName, name } = invoice;
  const entries = await heldTaxCorrections(fyo, { schemaName, name });
  const total = new Map<string, Money>();
  for (const e of entries) {
    const key = heldTaxPairKey(e.payment_account, e.account);
    total.set(key, (total.get(key) ?? fyo.pesa(0)).add(e.amount));
  }
  if ([...total.values()].every((m) => m.isZero())) return;
  const one = entries.length === 1;
  throw new JournalReferenceError(
    'INVOICE_HELD_TAX_CORRECTED',
    `Cannot cancel ${name}: ${entries.map((e) => e.name).join(', ')} ${
      one ? 'corrects' : 'correct'
    } its tax held until payment. Cancel ${
      one ? 'that entry' : 'those entries'
    } first. If the month is locked, reverse ${
      one ? 'it' : 'them'
    } with a new entry linked to ${name}.`
  );
}

/** A return, or an invoice with a live return. */
export async function hasReturns(fyo: Fyo, refDoc: Invoice): Promise<boolean> {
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
    // Issue 432: what Frappe Books' payments settled isn't in the position, and
    // without it no payment would be the last.
    const left = await leftBesideOldPayments(fyo, schemaName, name, position);
    const owed = left?.foreign ?? position?.foreign ?? total;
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

/** Whether `rest` is at most half of the smallest unit it is paid in. */
export function atMostHalfAUnit(
  fyo: Fyo,
  rest: Money,
  currency = fyo.singles.SystemSettings?.currency
): boolean {
  const decimals = getCurrencyMinorUnit(currency)?.decimals;
  if (decimals === undefined) return rest.isZero();
  const unit = fyo.pesa(1).div(10 ** decimals);
  return !rest.abs().mul(2).gt(unit);
}

/**
 * The pairs of accounts (`heldTaxPairKey`) on which the document's own held
 * tax is below zero, as for tax withheld or a credit note. Its settlement
 * moves an amount below zero there, and one above zero takes tax back.
 */
export async function heldTaxBelowZero(
  fyo: Fyo,
  { schemaName, name }: { schemaName: string; name: string }
): Promise<Set<string>> {
  const own = new Map<string, Money>();
  if (await fyo.db.exists(schemaName, name)) {
    const doc = (await fyo.doc.getDoc(schemaName, name)) as Invoice;
    for (const move of await heldTaxMovesOf(fyo, doc)) {
      const key = heldTaxPairKey(move.payment_account, move.account);
      own.set(key, (own.get(key) ?? fyo.pesa(0)).add(move.amount));
    }
  }
  return new Set([...own].filter(([, m]) => m.isNegative()).map(([k]) => k));
}

/** `share`, but no more than `waits` of a tax, which may be below zero. */
function atMost(share: Money, waits: Money, tax: Money): Money {
  if (tax.isNegative())
    return atMost(share.neg(), waits.neg(), tax.neg()).neg();
  if (waits.isNegative()) return waits.sub(waits);
  return share.gt(waits) ? waits : share;
}

/**
 * What `self` moves of `refDoc`'s held tax as it settles `settled` more of
 * it (in the invoice's currency), per (payment account, tax account), from
 * `moves` (what settling it in full moves: `heldTaxMovesOf`). Zero parts
 * are left out.
 *
 * Only for a settlement that isn't posted yet: it reads what the others moved
 * until now. What a posted one moved is in its own rows.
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

  // The last settlement takes what is left, where that can be read, and one
  // before it no more than that.
  const last =
    atMostHalfAUnit(
      fyo,
      total.sub(after),
      refDoc.isMultiCurrency ? refDoc.currency : undefined
    ) && !before.eq(total);
  const moved = (await hasReturns(fyo, refDoc))
    ? null
    : await heldTaxMoved(
        fyo,
        { schemaName: refDoc.schemaName, name: refDoc.name! },
        self,
        moves
      );
  const parts: HeldTaxMove[] = [];
  for (const move of moves) {
    const waits = moved
      ? move.amount.sub(
          moved.get(heldTaxPairKey(move.payment_account, move.account)) ?? zero
        )
      : null;
    const share = upTo(move.amount, after).sub(upTo(move.amount, before));
    const amount = !waits
      ? share
      : last
      ? waits
      : atMost(share, waits, move.amount);
    if (!amount.isZero()) {
      parts.push({ ...move, amount });
    }
  }
  return parts;
}
