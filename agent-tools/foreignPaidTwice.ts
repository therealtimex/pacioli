/**
 * Issue 432, Month end: invoices in another currency that Frappe Books recorded
 * a payment on and that Pacioli's own entries then paid as well, for more than
 * they come to. Until v0.4.77 nothing counted the first payment, so a person was
 * asked for all of it again. Read only, a reminder: nothing posted changes, and
 * an entry that puts it right on the invoice (money back) takes it off the list.
 *
 * What the old payment paid is known in the company's currency only. If it paid
 * the whole invoice, less what was sent back, everything paid after it is too much. If it paid a part,
 * its share is an estimate at the invoice's rate, so a small excess can be only
 * another rate on the day of that payment: up to a tenth of that share is named
 * on the invoice's own page only, with the rate that would explain it.
 *
 * Only Pacioli's entries count as a second payment. Goods that were sent back
 * take off what the invoice comes to; money owed for them alone isn't named.
 */
import type { Fyo } from 'fyo';
import { foreignInvoicePosition } from 'models/baseModels/Invoice/foreignInvoice';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { getCurrencyMinorUnit } from 'utils/currency';
import { companyCurrency } from './helpers';
import { dateToISO } from './money';

export interface ForeignPaidTwice {
  schemaName: string;
  name: string;
  party: string;
  currency: string;
  /** What it comes to in `currency`, less its credit notes. */
  total: string;
  /** What those credit notes took off, if any. */
  sentBack?: string;
  /** The payments that Frappe Books recorded, and about what they paid. */
  payments: string[];
  old: string;
  /** Pacioli's own entries on it, and what they paid. */
  entries: string[];
  paid: string;
  /** What is too much; only about, unless `exact`. */
  tooMuch: string;
  exact: boolean;
  /** The invoice's rate, and the one on the day of `payments` that makes it
   * right: none if nothing was left for them. */
  rates?: { invoice: string; needed: string };
}

type Raw = Record<string, unknown>;

export async function foreignPaidTwice(
  fyo: Fyo,
  toDate: string,
  /** This one alone, also with less than a tenth too much. */
  only?: { schemaName: string; name: string }
): Promise<ForeignPaidTwice[]> {
  const base = companyCurrency(fyo);
  const out: ForeignPaidTwice[] = [];
  for (const schemaName of [
    ModelNameEnum.PurchaseInvoice,
    ModelNameEnum.SalesInvoice,
  ]) {
    if (only && only.schemaName !== schemaName) continue;
    const old = new Set(
      (
        (await fyo.db.getAllRaw(ModelNameEnum.PaymentFor, {
          fields: ['referenceName'],
          filters: {
            referenceType: schemaName,
            ...(only ? { referenceName: only.name } : {}),
          },
        })) as Raw[]
      ).map((row) => String(row.referenceName))
    );
    if (!old.size) continue;
    const invoices = (await fyo.db.getAllRaw(schemaName, {
      fields: ['name', 'party', 'currency', 'date'],
      filters: {
        submitted: true,
        cancelled: false,
        ...(only ? { name: only.name } : {}),
      },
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
      const { entries, sum: ours } = await paidByEntries(
        fyo,
        schemaName,
        name,
        toDate
      );
      if (!ours.isPositive()) continue;
      // `before` is what these entries and the credit notes leave.
      const comesTo = before.foreign.add(ours);
      const over = paidForeign.sub(before.foreign);
      const tooMuch = over.gt(ours) ? ours : over;
      const sentBack = total.foreign.sub(comesTo).round(decimalsOf(position));
      const { currency } = position;
      const decimals = decimalsOf(position);
      // All that it comes to, less its notes, as amounts are shown.
      const exact =
        Number(paidForeign.round(decimals)) >= Number(comesTo.round(decimals));
      const none = fyo.pesa(0);
      const least = exact || only ? none : paidForeign.mul(0.1);
      if (!tooMuch.gt(least) || !Number(tooMuch.round(decimals))) continue;
      const left = comesTo.sub(ours);
      out.push({
        schemaName,
        name,
        party: String(invoice.party),
        currency,
        total: comesTo.round(decimals),
        ...(Number(sentBack) > 0 ? { sentBack } : {}),
        payments,
        old: paidForeign.round(decimals),
        entries,
        paid: ours.round(decimals),
        tooMuch: tooMuch.round(decimals),
        exact,
        ...(!exact && left.isPositive()
          ? {
              rates: {
                invoice: shortRate(position.rate),
                needed: shortRate(paid.float / left.float),
              },
            }
          : {}),
      });
    }
  }
  return out.sort((a, b) => (a.name < b.name ? -1 : 1));
}

const decimalsOf = ({ currency }: { currency: string }) =>
  getCurrencyMinorUnit(currency)?.decimals ?? 2;

/** A rate as a person reads it: 27716.19, 0.0000394. */
const shortRate = (rate: number) =>
  String(Number(rate >= 1000 ? rate.toFixed(0) : rate.toPrecision(5)));

/** The live entries by `toDate` that paid some of the invoice, and how much. */
async function paidByEntries(
  fyo: Fyo,
  referenceType: string,
  referenceName: string,
  toDate: string
): Promise<{ entries: string[]; sum: Money }> {
  const lines = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: ['parent', 'foreignDebit', 'foreignCredit'],
    filters: { referenceType, referenceName, fxAdjustment: false },
  })) as Raw[];
  if (!lines.length) return { entries: [], sum: fyo.pesa(0) };
  const live = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name', 'date'],
    filters: {
      name: ['in', [...new Set(lines.map((line) => String(line.parent)))]],
      submitted: true,
      cancelled: false,
    } as never,
  })) as Raw[];
  const entries = live
    .filter((entry) => (dateToISO(entry.date) ?? '') <= toDate)
    .map((entry) => String(entry.name))
    .sort();
  const money = (v: unknown) => fyo.pesa(String(v || 0));
  const sum = lines
    .filter((line) => entries.includes(String(line.parent)))
    .reduce(
      (all, line) =>
        all.add(money(line.foreignCredit)).sub(money(line.foreignDebit)),
      fyo.pesa(0)
    );
  return {
    entries,
    sum: referenceType === ModelNameEnum.SalesInvoice ? sum : sum.neg(),
  };
}

/** Beside the invoice on its own page: also a little too much. */
export async function withForeignPaidTwice(
  fyo: Fyo,
  doc: { schemaName: string; name: string }
): Promise<{ foreignPaidTwice?: ForeignPaidTwice }> {
  const [found] = await foreignPaidTwice(fyo, '9999-12-31', doc);
  return found ? { foreignPaidTwice: found } : {};
}
