/**
 * Issue 436: posted invoices and bills in another currency at an exchange
 * rate of 1. It is right only for two currencies of the same value. Pacioli
 * up to v0.4.78 drafted a bill from a goods receipt so (222,739 đồng became
 * 222,739 dollars), and nothing named it once it was posted.
 *
 * At Month end those still owed on `toDate`, whatever their date, and those
 * dated in the period; in the agent's lists all of them, as too much may have
 * been paid. A credit or debit note follows its invoice, so it isn't listed. A
 * reminder: it stops nothing.
 */
import type { Fyo } from 'fyo';
import { foreignInvoicePosition } from 'models/baseModels/Invoice/foreignInvoice';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import { companyCurrency } from './helpers';
import { moneyToString } from './money';

export interface RateOfOne {
  schemaName: string;
  name: string;
  party: string;
  date: string;
  currency: string;
  /** Its total: the same number in `currency` and in the books' currency. */
  total: string;
  /** What is still owed in `currency`, on the last day of the period. */
  owed: string;
}

export async function ratesOfOne(
  fyo: Fyo,
  period?: { fromDate: string; toDate: string }
): Promise<RateOfOne[]> {
  const base = companyCurrency(fyo);
  const out: RateOfOne[] = [];
  for (const schemaName of [
    ModelNameEnum.PurchaseInvoice,
    ModelNameEnum.SalesInvoice,
  ]) {
    const rows = (await fyo.db.getAllRaw(schemaName, {
      fields: [
        ...['name', 'party', 'date', 'currency', 'exchangeRate'],
        ...['grandTotal', 'returnAgainst'],
      ],
      filters: { submitted: true, cancelled: false },
    })) as Record<string, unknown>[];
    for (const row of rows) {
      if (!row.currency || row.currency === base || row.returnAgainst) continue;
      if (Number(row.exchangeRate) !== 1) continue;
      const date = calendarDateString(row.date) ?? '';
      if (period && date > period.toDate) continue;
      const name = String(row.name);
      const position = await foreignInvoicePosition(
        fyo,
        schemaName,
        name,
        undefined,
        [],
        period?.toDate
      );
      const owed = position?.foreign ?? fyo.pesa(0);
      if (period && owed.isZero() && date < period.fromDate) continue;
      out.push({
        schemaName,
        name,
        party: String(row.party),
        date,
        currency: String(row.currency),
        total: moneyToString(fyo.pesa(String(row.grandTotal ?? 0))),
        owed: moneyToString(owed),
      });
    }
  }
  return out.sort(
    (a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name)
  );
}
