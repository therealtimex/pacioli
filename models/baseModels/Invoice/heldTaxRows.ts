/**
 * Issue 291: every posted row of tax held until payment (see heldTax.ts), one
 * by one: what bills, sales and their notes put on a holding account as tax,
 * and what payments and journal entries moved out of it. The holding account
 * itself says less: Vietnam's 1388 holds other receivables too.
 *
 * Live documents only: a cancelled one's ledger rows are reversed and left out
 * by the readers of the ledger.
 */
import type { Fyo } from 'fyo';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { heldTaxMovesOf } from './heldTax';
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

export async function heldTaxRows(fyo: Fyo): Promise<HeldTaxRow[]> {
  const details = (
    (await fyo.db.getAllRaw(ModelNameEnum.TaxDetail, {
      fields: ['parent', 'account', 'payment_account'],
    })) as Raw[]
  ).filter((d) => d.payment_account && d.payment_account !== d.account);
  if (!details.length) return [];
  const templates = [...new Set(details.map((d) => String(d.parent)))];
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
    for (const [name, date] of live) {
      const invoice = (await fyo.doc.getDoc(schemaName, name)) as Invoice;
      for (const move of await heldTaxMovesOf(fyo, invoice)) {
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
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}
