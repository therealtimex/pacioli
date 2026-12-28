/**
 * Issues 353 and 420: invoices whose payments moved something else than their
 * held tax to the account it belongs on. Versions before issue 353 split it in
 * proportion, which goes wrong when a charge below zero on the same account
 * leaves nothing or next to nothing there; Frappe Books moved the whole tax
 * with the first payment, and Pacioli before issue 420 its shares on top; or an
 * accountant's linked entry moved it by hand. Read only.
 *
 * `paid`: nothing is open, or at most half of the smallest unit of the
 * invoice's currency. The entry that puts it right is named.
 * `open`: more than the whole tax was moved already. No entry: the last payment
 * takes the rest back by itself (heldTax.ts).
 * `unknown`: something doesn't add up, but no one amount is right: an invoice
 * with a credit note, whose settlements keep their share, or one that an old
 * payment settled together with others and moved something else than the whole
 * tax of each (heldTax.ts), so nobody knows how much for which. One that adds
 * up isn't named.
 *
 * What was moved is every live settlement's part and every linked correcting
 * entry's (models/baseModels/Invoice/heldTaxRows.ts), so an invoice leaves the
 * list once either is put right.
 *
 * A difference of one smallest unit isn't named.
 *
 * It reads the books as they are now: `toDate` only leaves out later invoices.
 * An earlier month doesn't name one that was put right since.
 */
import type { Fyo } from 'fyo';
import {
  atMostHalfAUnit,
  heldTaxMoved,
  heldTaxPairKey,
  OldPaymentsRead,
} from 'models/baseModels/Invoice/heldTax';
import { HeldTaxRow, heldTaxRows } from 'models/baseModels/Invoice/heldTaxRows';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { moneyToString } from './money';

export interface HeldTaxWrong {
  kind: 'paid' | 'open' | 'unknown';
  schemaName: string;
  name: string;
  /** `unknown`: it has a credit note or a debit note. */
  hasNote?: true;
  /** Accounts, by name: where the tax was held, and where it belongs. */
  held: string;
  account: string;
  /** What the settlements moved, and what is right; not for `unknown`. */
  moved?: string;
  right?: string;
  /**
   * `paid`: the entry that puts it right instead, when no payment can; `open`:
   * what the last payment takes back.
   */
  amount?: string;
  debit?: string;
  credit?: string;
  /** What moved it, oldest first. */
  settledBy: { schemaName: string; name: string; date: string }[];
}

/** The paid ones together: from `held` to `account`, too much or too little. */
export interface HeldTaxTotal {
  held: string;
  account: string;
  tooMuch: boolean;
  amount: string;
  count: number;
}

const INVOICES = [
  ModelNameEnum.SalesInvoice,
  ModelNameEnum.PurchaseInvoice,
] as string[];

type Raw = Record<string, unknown>;

/**
 * The live invoices and notes that somebody can still pay something of, by type and
 * name. What is open is kept in the company's currency: 0.21 rupees of an
 * invoice in dollars are less than a cent.
 */
async function stillOpen(fyo: Fyo): Promise<Set<string>> {
  const all = new Set<string>();
  const company = fyo.singles.SystemSettings?.currency;
  for (const schemaName of INVOICES)
    for (const r of (await fyo.db.getAllRaw(schemaName, {
      fields: ['name', 'outstandingAmount', 'currency', 'exchangeRate'],
      filters: { submitted: true, cancelled: false },
    })) as Raw[]) {
      const open = fyo.pesa(String(r.outstandingAmount ?? 0));
      const rate = Number(r.exchangeRate);
      const foreign = r.currency && r.currency !== company && rate > 0;
      const isPaid = foreign
        ? atMostHalfAUnit(fyo, open.div(rate), String(r.currency))
        : atMostHalfAUnit(fyo, open);
      if (!isPaid) all.add(`${schemaName} ${String(r.name)}`);
    }
  return all;
}

/** The invoices of each payment from before issue 229, by type and name. */
async function settledByOld(
  fyo: Fyo,
  rows: HeldTaxRow[]
): Promise<Map<string, Set<string>>> {
  const settled = new Map<string, Set<string>>();
  const old = [...new Set(rows.filter((r) => !r.invoice).map((r) => r.name))];
  if (!old.length) return settled;
  for (const r of (await fyo.db.getAllRaw(ModelNameEnum.PaymentFor, {
    fields: ['parent', 'referenceType', 'referenceName'],
    filters: { parent: ['in', old] },
  })) as Raw[]) {
    const of = settled.get(String(r.parent)) ?? new Set<string>();
    of.add(`${String(r.referenceType)} ${String(r.referenceName)}`);
    settled.set(String(r.parent), of);
  }
  return settled;
}

export async function heldTaxWrong(
  fyo: Fyo,
  toDate: string
): Promise<HeldTaxWrong[]> {
  const rows = await heldTaxRows(fyo);
  if (!rows.length) return [];
  const settlements = rows.filter((r) => !INVOICES.includes(r.schemaName));
  const old = await settledByOld(fyo, settlements);
  const open = await stillOpen(fyo);
  const isPaid = (r: HeldTaxRow) => !open.has(`${r.schemaName} ${r.name}`);
  const out: HeldTaxWrong[] = [];
  const read: OldPaymentsRead = new Map();

  for (const row of rows) {
    if (!INVOICES.includes(row.schemaName)) continue;
    if (row.invoice !== row.name || row.date > toDate) continue;
    const { schemaName, name, holding, releasedTo } = row;
    const sameTax = (r: HeldTaxRow) =>
      r.holding === holding && r.releasedTo === releasedTo;
    const notes = rows.filter(
      (r) =>
        r.schemaName === schemaName &&
        r.invoice === name &&
        r.name !== name &&
        sameTax(r)
    );
    const of = new Set([name, ...notes.map((r) => r.name)]);
    let together = false;
    const by: HeldTaxRow[] = [];
    for (const s of settlements) {
      if (!sameTax(s)) continue;
      if (s.invoice) {
        if (of.has(s.invoice)) by.push(s);
        continue;
      }
      const invoices = old.get(s.name);
      if (![...of].some((n) => invoices?.has(`${schemaName} ${n}`))) continue;
      if (invoices!.size > 1) together = true;
      by.push(s);
    }
    const paid = isPaid(row);
    if (!by.length && !paid) continue;

    const found = {
      schemaName,
      name,
      held: holding,
      account: releasedTo,
      settledBy: by.map(({ schemaName, name, date }) => ({
        schemaName,
        name,
        date,
      })),
    };
    const moves = notes.length
      ? null
      : await heldTaxMoved(
          fyo,
          { schemaName, name },
          { schemaName: '' },
          [],
          read
        );
    if (together && !moves) {
      // One payment that settled each in full moved the tax of each.
      if (!paid || by.length > 1)
        out.push({
          kind: 'unknown',
          ...found,
          ...(notes.length ? { hasNote: true as const } : {}),
        });
      continue;
    }

    // Debit less credit on the holding account: nothing is left when right.
    const sum = (of: HeldTaxRow[]) =>
      of.reduce((a, r) => a.add(r.amount), row.amount);
    if (notes.length) {
      const left = sum([...notes, ...by]);
      // Each settlement's share is rounded.
      const rounding = (left: Money) =>
        atMostHalfAUnit(fyo, left.div(2 * by.length + 2));
      const tooMuch = tooMuchOf(
        row.amount,
        sum(
          by.filter((s) =>
            s.invoice
              ? s.invoice === name
              : old.get(s.name)?.has(`${schemaName} ${name}`)
          )
        )
      );
      if (
        ([row, ...notes].every(isPaid) && !rounding(left)) ||
        !rounding(tooMuch)
      )
        out.push({ kind: 'unknown', ...found, hasNote: true });
      continue;
    }

    if (!moves || (!together && sum(by).isZero())) continue;
    const sale = schemaName === ModelNameEnum.SalesInvoice;
    const right = sale ? row.amount.neg() : row.amount;
    const moved = moves.get(heldTaxPairKey(releasedTo, holding)) ?? fyo.pesa(0);
    const toMove = right.sub(moved);
    // Nobody makes an entry for a cent.
    if (atMostHalfAUnit(fyo, toMove.div(2))) continue;
    const figures = {
      moved: moneyToString(moved),
      right: moneyToString(right),
      amount: moneyToString(toMove.abs()),
    };
    if (!paid) {
      if (!tooMuchOf(right, toMove).isZero())
        out.push({ kind: 'open', ...found, ...figures });
      continue;
    }
    // A sale's tax leaves the holding account by a debit, a bill's by a credit.
    const [debit, credit] =
      toMove.isPositive() === sale
        ? [holding, releasedTo]
        : [releasedTo, holding];
    out.push({ kind: 'paid', ...found, ...figures, debit, credit });
  }
  return out;
}

/** How far `left` of a tax is beyond nothing: more was moved than all of it. */
const tooMuchOf = (tax: Money, left: Money): Money =>
  left.isZero() || left.isNegative() === tax.isNegative()
    ? left.sub(left)
    : left.abs();

/**
 * What was moved wrongly for the paid ones, too much and too little apart. No
 * entry for all of them: only one that is linked to one invoice counts.
 */
export function heldTaxTotals(fyo: Fyo, wrong: HeldTaxWrong[]): HeldTaxTotal[] {
  const totals = new Map<string, HeldTaxTotal>();
  for (const { kind, held, account, moved, right, amount } of wrong) {
    if (kind !== 'paid' || !moved || !right || !amount) continue;
    // Of a tax below zero, too much is further below.
    const below = fyo.pesa(right).isNegative();
    const tooMuch = below
      ? fyo.pesa(moved).lt(fyo.pesa(right))
      : fyo.pesa(moved).gt(fyo.pesa(right));
    const key = JSON.stringify([held, account, tooMuch]);
    const of = totals.get(key);
    totals.set(key, {
      held,
      account,
      tooMuch,
      amount: moneyToString(fyo.pesa(of?.amount ?? 0).add(fyo.pesa(amount))),
      count: (of?.count ?? 0) + 1,
    });
  }
  return [...totals.values()];
}
