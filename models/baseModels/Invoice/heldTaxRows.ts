/**
 * Issue 291: every posted row of tax held until payment (see heldTax.ts), one
 * by one: what bills, sales and their notes put on a holding account as tax,
 * and what payments and journal entries moved out of it. The holding account
 * itself says less: Vietnam's 1388 holds other receivables too.
 *
 * Whether an invoice's tax was held goes by its template's rows as they are
 * now, as posting a settlement does: a template in use can't be changed. An
 * invoice's row is its own tax (issue 299), also where a charge below zero on
 * the same account makes a settlement move something else.
 *
 * Live documents only: a cancelled one's ledger rows are reversed and left out
 * by the readers of the ledger.
 */
import type { Fyo } from 'fyo';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { heldTaxCorrections, heldTaxMovesOf } from './heldTax';
import type { Invoice } from './Invoice';

export interface HeldTaxRow {
  schemaName: string;
  name: string;
  /** Posting date, `YYYY-MM-DD`. */
  date: string;
  /** The account the tax is held on, and the one a settlement moves it to. */
  holding: string;
  releasedTo: string;
  /** Debit less credit on `holding`, in the books' currency. */
  amount: Money;
  /**
   * The invoice whose tax it is, also on its note; null on a payment posted
   * before issue 229.
   */
  invoice: string | null;
  /** An entry that corrects what was moved (issue 353), not a settlement. */
  correction?: true;
}

/**
 * Of `rows`, what to add to the balances of these accounts: tax that waits for
 * one of them. What waits on one of them too, such as 1331-01 for 1331, is in
 * its balance already, and so is what a settlement moves between the two.
 */
export const heldBesides = (
  rows: HeldTaxRow[],
  accounts: Iterable<string>
): HeldTaxRow[] => {
  const read = new Set(accounts);
  return rows.filter((r) => read.has(r.releasedTo) && !read.has(r.holding));
};

/**
 * What still waits, by bill with its notes: the sum of those above zero, and
 * of those below, such as a note for a bill that was paid. Null where a payment
 * doesn't say whose tax it moved.
 */
export function heldBothWays(
  rows: HeldTaxRow[]
): { above: Money[]; below: Money[] } | null {
  /** A note's own row has its bill, its refund has the note; a note of a note. */
  const next = new Map(rows.map((r) => [r.name, r.invoice]));
  const billOf = (name: string) => {
    const seen = new Set<string>();
    let at = name;
    for (let to = next.get(at); to && !seen.has(to); to = next.get(at)) {
      seen.add(to);
      at = to;
    }
    return at;
  };
  const left = new Map<string, Money>();
  for (const r of rows) {
    if (r.invoice === null) return null;
    const bill = billOf(r.invoice);
    left.set(bill, left.get(bill)?.add(r.amount) ?? r.amount);
  }
  const all = [...left.values()];
  return {
    above: all.filter((x) => x.isPositive()),
    below: all.filter((x) => x.isNegative()).map((x) => x.neg()),
  };
}

type Raw = Record<string, unknown>;

/** The live ones among `names`, with their dates. */
async function liveOf(
  fyo: Fyo,
  schemaName: string,
  names: Iterable<unknown>
): Promise<Map<string, string>> {
  const of = [...new Set([...names].map(String))];
  if (!of.length) return new Map();
  const rows = (await fyo.db.getAllRaw(schemaName, {
    fields: ['name', 'date'],
    filters: { name: ['in', of], submitted: true, cancelled: false },
  })) as Raw[];
  return new Map(
    rows.map((r) => [
      String(r.name),
      calendarDateString(r.date as string) ?? '',
    ])
  );
}

/**
 * What `heldTaxMovesOf` gives for the plain invoices among `names`, from their
 * stored tax rows and without opening each: in the company's currency, with
 * every tax account they use going to one place in all templates, and no VAT
 * in the cost. The others are left out, and are opened.
 */
async function plainMoves(
  fyo: Fyo,
  schemaName: string,
  names: string[],
  details: Raw[]
): Promise<Map<string, { returnAgainst: string | null; moves: PlainMove[] }>> {
  const out = new Map<
    string,
    { returnAgainst: string | null; moves: PlainMove[] }
  >();
  if (!names.length) return out;
  const targets = new Map<string, Set<string>>();
  for (const d of details) {
    const at = targets.get(String(d.account)) ?? new Set();
    at.add(String(d.payment_account || ''));
    targets.set(String(d.account), at);
  }
  const books = fyo.singles.SystemSettings?.currency;
  const bills = schemaName === ModelNameEnum.PurchaseInvoice;
  for (const r of (await fyo.db.getAllRaw(schemaName, {
    fields: [
      'name',
      'currency',
      'exchangeRate',
      'returnAgainst',
      ...(bills ? ['vatPostedTo'] : []),
    ],
    filters: { name: ['in', names] },
  })) as Raw[])
    if (
      r.currency === books &&
      Number(r.exchangeRate ?? 1) === 1 &&
      // Issue 287: its rows were posted to its lines; opened, it holds none.
      r.vatPostedTo !== 'Cost'
    )
      out.set(String(r.name), {
        returnAgainst: r.returnAgainst ? String(r.returnAgainst) : null,
        moves: [],
      });
  for (const r of (await fyo.db.getAllRaw(ModelNameEnum.TaxSummary, {
    fields: ['parent', 'account', 'amount'],
    filters: { parentSchemaName: schemaName, parent: ['in', names] },
  })) as Raw[]) {
    const at = out.get(String(r.parent));
    if (!at) continue;
    const account = String(r.account);
    const to = targets.get(account);
    // Not in any template any more, or to more than one place.
    if (to?.size !== 1) {
      out.delete(String(r.parent));
      continue;
    }
    const [payment_account] = to;
    if (!payment_account) continue;
    const amount = fyo.pesa(String(r.amount ?? 0));
    const move = at.moves.find((m) => m.account === account);
    if (move) move.amount = move.amount.add(amount);
    else at.moves.push({ account, payment_account, amount });
  }
  return out;
}

type PlainMove = { account: string; payment_account: string; amount: Money };

export async function heldTaxRows(fyo: Fyo): Promise<HeldTaxRow[]> {
  const details = (await fyo.db.getAllRaw(ModelNameEnum.TaxDetail, {
    fields: ['parent', 'account', 'payment_account'],
  })) as Raw[];
  const holding = details.filter(
    (d) => d.payment_account && d.payment_account !== d.account
  );
  if (!holding.length) return [];
  const templates = [...new Set(holding.map((d) => String(d.parent)))];
  const money = (v: unknown) =>
    fyo.pesa(v === null || v === undefined || v === '' ? 0 : String(v));
  const out: HeldTaxRow[] = [];

  for (const schemaName of [
    ModelNameEnum.SalesInvoice,
    ModelNameEnum.PurchaseInvoice,
  ]) {
    const items = (await fyo.db.getAllRaw(`${schemaName}Item`, {
      fields: ['parent'],
      filters: { tax: ['in', templates] },
    })) as Raw[];
    const live = await liveOf(
      fyo,
      schemaName,
      items.map((r) => r.parent)
    );
    const plain = await plainMoves(fyo, schemaName, [...live.keys()], details);
    for (const [name, date] of live) {
      const known = plain.get(name);
      const invoice =
        known ?? ((await fyo.doc.getDoc(schemaName, name)) as Invoice);
      for (const move of known?.moves ??
        (await heldTaxMovesOf(fyo, invoice as Invoice))) {
        if (move.payment_account === move.account || move.amount.isZero())
          continue;
        out.push({
          schemaName,
          name,
          date,
          holding: move.account,
          releasedTo: move.payment_account,
          amount:
            schemaName === ModelNameEnum.SalesInvoice
              ? move.amount.neg()
              : move.amount,
          invoice: (invoice.returnAgainst as string) || name,
        });
      }
    }
  }

  // A payment's tax rows. One posted before they named their invoice goes by
  // what it settles.
  const paid = (await fyo.db.getAllRaw(ModelNameEnum.TaxSummary, {
    fields: [
      'parent',
      'account',
      'from_account',
      'amount',
      'heldTaxOfType',
      'heldTaxOf',
    ],
    filters: { parentSchemaName: ModelNameEnum.Payment },
  })) as Raw[];
  const payments = await liveOf(
    fyo,
    ModelNameEnum.Payment,
    paid.map((r) => r.parent)
  );
  for (const r of paid) {
    const name = String(r.parent);
    const date = payments.get(name);
    if (date === undefined || !r.from_account) continue;
    const type =
      r.heldTaxOfType ??
      (
        (await fyo.db.getAllRaw(ModelNameEnum.PaymentFor, {
          fields: ['referenceType'],
          filters: { parent: name },
        })) as Raw[]
      )[0]?.referenceType;
    const amount = money(r.amount);
    out.push({
      schemaName: ModelNameEnum.Payment,
      name,
      date,
      holding: String(r.from_account),
      releasedTo: String(r.account),
      amount: type === ModelNameEnum.SalesInvoice ? amount : amount.neg(),
      invoice: r.heldTaxOf ? String(r.heldTaxOf) : null,
    });
  }

  // A journal entry's generated lines come in pairs: the holding account's,
  // then the payment account's.
  const lines = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: [
      'parent',
      'idx',
      'account',
      'debit',
      'credit',
      'heldTaxFrom',
      'heldTaxOf',
    ],
    filters: { heldTaxOfType: ['in', ['SalesInvoice', 'PurchaseInvoice']] },
  })) as Raw[];
  const entries = await liveOf(
    fyo,
    ModelNameEnum.JournalEntry,
    lines.map((l) => l.parent)
  );
  for (const l of lines) {
    const name = String(l.parent);
    const date = entries.get(name);
    if (date === undefined || l.account === l.heldTaxFrom) continue;
    out.push({
      schemaName: ModelNameEnum.JournalEntry,
      name,
      date,
      holding: String(l.heldTaxFrom),
      releasedTo: String(l.account),
      // What came to the payment account left the holding one.
      amount: money(l.credit).sub(money(l.debit)),
      invoice: String(l.heldTaxOf),
    });
  }
  // Issue 353: and the entries that correct what the settlements moved.
  for (const c of await heldTaxCorrections(fyo))
    out.push({
      schemaName: ModelNameEnum.JournalEntry,
      name: c.name,
      date: c.date,
      holding: c.account,
      releasedTo: c.payment_account,
      amount:
        c.invoice.schemaName === ModelNameEnum.SalesInvoice
          ? c.amount
          : c.amount.neg(),
      invoice: c.invoice.name,
      correction: true,
    });
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}
