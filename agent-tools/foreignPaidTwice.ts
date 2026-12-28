/**
 * Issue 432, Month end: invoices in another currency that Frappe Books recorded
 * a payment on and that Pacioli's own entries then paid as well, for more than
 * they come to. Until v0.4.77 nothing counted the first payment, so a person was
 * asked for all of it again. Read only, a reminder: nothing posted changes, and
 * an entry that puts it right on the invoice (money back) takes it off the list.
 *
 * What the old payment paid is known in the company's currency only. If it paid
 * the whole invoice, everything paid after it is too much. If it paid a part,
 * its share is an estimate at the invoice's rate, so a small excess can be only
 * another rate on the day of that payment: up to a tenth of that share is not
 * named.
 */
import type { Fyo } from 'fyo';
import { foreignInvoicePosition } from 'models/baseModels/Invoice/foreignInvoice';
import { ModelNameEnum } from 'models/types';
import { getCurrencyMinorUnit } from 'utils/currency';
import { companyCurrency } from './helpers';
import { dateToISO } from './money';

export interface ForeignPaidTwice {
  schemaName: string;
  name: string;
  party: string;
  currency: string;
  /** All of the invoice, in `currency`. */
  total: string;
  /** The payments that Frappe Books recorded, and about what they paid. */
  payments: string[];
  old: string;
  /** Pacioli's own entries on it, and what they paid. */
  entries: string[];
  paid: string;
  /** What is too much; only about, unless `exact`. */
  tooMuch: string;
  exact: boolean;
}

type Raw = Record<string, unknown>;

export async function foreignPaidTwice(
  fyo: Fyo,
  toDate: string
): Promise<ForeignPaidTwice[]> {
  const base = companyCurrency(fyo);
  const out: ForeignPaidTwice[] = [];
  for (const schemaName of [
    ModelNameEnum.PurchaseInvoice,
    ModelNameEnum.SalesInvoice,
  ]) {
    const old = new Set(
      (
        (await fyo.db.getAllRaw(ModelNameEnum.PaymentFor, {
          fields: ['referenceName'],
          filters: { referenceType: schemaName },
        })) as Raw[]
      ).map((row) => String(row.referenceName))
    );
    if (!old.size) continue;
    const invoices = (await fyo.db.getAllRaw(schemaName, {
      fields: ['name', 'party', 'currency', 'date'],
      filters: { submitted: true, cancelled: false },
    })) as Raw[];
    for (const invoice of invoices) {
      const name = String(invoice.name);
      if (!old.has(name) || !invoice.currency || invoice.currency === base)
        continue;
      if ((dateToISO(invoice.date) ?? '') > toDate) continue;
      const position = await foreignInvoicePosition(
        fyo,
        schemaName,
        name,
        undefined,
        [],
        toDate
      );
      if (!position?.old) continue;
      const { before, total, paidForeign, payments, paid } = position.old;
      const ours = total.foreign.sub(before.foreign);
      const tooMuch = paidForeign.sub(before.foreign);
      const exact = paid.gte(total.base);
      const { currency } = position;
      const decimals = getCurrencyMinorUnit(currency)?.decimals ?? 2;
      const least = exact ? fyo.pesa(0) : paidForeign.mul(0.1);
      if (!ours.isPositive() || !tooMuch.gt(least)) continue;
      out.push({
        schemaName,
        name,
        party: String(invoice.party),
        currency,
        total: total.foreign.round(decimals),
        payments,
        old: paidForeign.round(decimals),
        entries: await entriesOn(fyo, schemaName, name, toDate),
        paid: ours.round(decimals),
        tooMuch: tooMuch.round(decimals),
        exact,
      });
    }
  }
  return out.sort((a, b) => (a.name < b.name ? -1 : 1));
}

/** The live entries by `toDate` that paid some of the invoice. */
async function entriesOn(
  fyo: Fyo,
  referenceType: string,
  referenceName: string,
  toDate: string
): Promise<string[]> {
  const lines = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: ['parent'],
    filters: { referenceType, referenceName, fxAdjustment: false },
  })) as Raw[];
  if (!lines.length) return [];
  const entries = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name', 'date'],
    filters: {
      name: ['in', [...new Set(lines.map((line) => String(line.parent)))]],
      submitted: true,
      cancelled: false,
    } as never,
  })) as Raw[];
  return entries
    .filter((entry) => (dateToISO(entry.date) ?? '') <= toDate)
    .map((entry) => String(entry.name))
    .sort();
}
