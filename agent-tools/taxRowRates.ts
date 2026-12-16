/**
 * Pacioli (task gst1, Refs #175): the rates inside each of an invoice's tax
 * rows, read from its lines; task pr1: an order's (Order.getTaxItems) and a
 * quote's (it extends Invoice) too.
 *
 * Outside Vietnam an invoice's tax summary has one row per tax account, so
 * lines at different rates on one account (India's GST-5 and GST-18 both on
 * CGST and SGST; Singapore's ZR and SR on GST-Output) share a row, and the
 * row's stored `rate` is one line's (the first's). The stored row is left as
 * it is (it is in the approved posting content; lead, gst1 Q1); readers that
 * show a rate take it from here instead.
 *
 * For each stored row: its parts, one per rate, each with the base it was
 * worked out on and its tax, from the lines' templates (Invoice.getTaxItems;
 * a used template is frozen, TAX_TEMPLATE_IN_USE, so a posted invoice reads
 * as it posted). Each part is rounded to the currency's minor unit and what
 * is left of the row's stored amount (what posted) goes to the part with the
 * largest tax, so the parts add up to the row exactly, as the GST register's
 * categories do. Lowest rate first. In the document's currency, as the row.
 *
 * `round` is for a quote, whose amounts are stored unrounded and rounded as
 * they are read: its rows are rounded by it too, so the parts add up to the
 * row as it reads.
 */
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import type { Money } from 'pesa';
import { moneyToString } from './money';

export interface TaxRatePart {
  rate: number;
  /** The value taxed at this rate; null when no line gives it. */
  base: Money | null;
  amount: Money;
}

export interface TaxRowRates {
  account: string;
  /** The one rate of the row's lines; null when they differ. */
  rate: number | null;
  amount: Money;
  parts: TaxRatePart[];
}

const norm = (rate: number) => Math.round(Number(rate) * 1e6) / 1e6;

/** The document's own tax rows as a read gives them (`taxes[]`). */
export async function readTaxRows(doc: Doc, round?: (amount: Money) => Money) {
  return (await taxRowRates(doc, round)).map((row) => ({
    account: row.account,
    rate: row.rate,
    amount: moneyToString(row.amount),
    rates: row.parts.map((p) => ({
      rate: p.rate,
      base: p.base ? moneyToString(p.base) : null,
      amount: moneyToString(p.amount),
    })),
  }));
}

export async function taxRowRates(
  doc: Doc,
  roundRead?: (amount: Money) => Money
): Promise<TaxRowRates[]> {
  const invoice = doc as Invoice;
  const rows = (invoice.taxes ?? []) as Doc[];
  if (!rows.length) return [];
  const fyo = invoice.fyo;
  const perRate = isVietnamCompany(fyo);

  // Per account and rate, from the lines: base and tax, unrounded.
  const groups = new Map<
    string,
    { account: string; rate: number; base: Money; amount: Money }
  >();
  // A document with no getTaxItems: its rows as stored.
  const items =
    typeof invoice.getTaxItems === 'function'
      ? await invoice.getTaxItems()
      : [];
  for (const { details, fullAmount, taxAmount } of items) {
    const rate = norm(details.rate);
    const key = `${details.account}\u0000${rate}`;
    const g = groups.get(key) ?? {
      account: details.account,
      rate,
      base: fyo.pesa(0),
      amount: fyo.pesa(0),
    };
    g.base = g.base.add(fullAmount);
    g.amount = g.amount.add(taxAmount);
    groups.set(key, g);
  }
  const round = (m: Money) =>
    roundRead
      ? roundRead(m)
      : typeof invoice.roundToMinorUnit === 'function'
      ? invoice.roundToMinorUnit(m)
      : m;

  return rows.map((row) => {
    const account = String(row.account ?? '');
    const amount = (row.amount as Money | undefined) ?? fyo.pesa(0);
    const stored = roundRead ? roundRead(amount) : amount;
    const storedRate = norm(Number(row.rate ?? 0));
    const mine = [...groups.values()]
      .filter(
        (g) => g.account === account && (!perRate || g.rate === storedRate)
      )
      .sort((a, b) => a.rate - b.rate);
    if (!mine.length) {
      // No line gives this row (none should): as stored.
      return {
        account,
        rate: storedRate,
        amount: stored,
        parts: [{ rate: storedRate, base: null, amount: stored }],
      };
    }
    const parts: TaxRatePart[] = mine.map((g) => ({
      rate: g.rate,
      base: round(g.base),
      amount: round(g.amount),
    }));
    const left = parts.reduce((a, p) => a.sub(p.amount), stored);
    if (!left.isZero()) {
      let largest = 0;
      for (let i = 1; i < parts.length; i++)
        if (parts[i].amount.abs().gt(parts[largest].amount.abs())) largest = i;
      parts[largest].amount = parts[largest].amount.add(left);
    }
    return {
      account,
      rate: parts.length === 1 ? parts[0].rate : null,
      amount: stored,
      parts,
    };
  });
}
