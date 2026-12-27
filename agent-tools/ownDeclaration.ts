/**
 * A business household and an individual landlord declare their own VAT, as a %
 * of revenue; a company is another taxpayer, with its own tax code, from the
 * day of its registration certificate (Decree 168/2025, Art. 27(4); Circular
 * 90/2026, Art. 27(1)(c)). So the company's return, 01/GTGT, is for none of
 * their days, though one file can have both when its owner changed the type.
 */
import type { Fyo } from 'fyo';
import {
  organizationTypeHistory,
  organizationTypeOn,
} from 'models/organizationType';
import { ModelNameEnum } from 'models/types';
import { dayBefore } from 'models/vatMethod';
import type { VatListResult, VatListRow } from 'reports/vn/vatInvoiceList';
import { formatUnits, parseUnits, Units, ZERO } from './decimal';
import { ledgerDateToISO } from './money';

export type OwnTaxpayer = 'household' | 'landlord';

export interface TaxpayerDays {
  fromDate: string;
  toDate: string;
  /** Null: a company of any type. */
  type: OwnTaxpayer | null;
}

const ownTaxpayer = (type: string | null): OwnTaxpayer | null =>
  type === 'household' || type === 'landlord' ? type : null;

/** The days cut wherever the taxpayer is another one. */
export async function taxpayerDays(
  fyo: Fyo,
  fromDate: string,
  toDate: string
): Promise<TaxpayerDays[]> {
  const starts = (await organizationTypeHistory(fyo))
    .map((h) => h.effectiveFrom)
    .filter((day) => day > fromDate && day <= toDate);
  const spans: TaxpayerDays[] = [];
  for (const day of [...new Set([fromDate, ...starts])].sort()) {
    const type = ownTaxpayer(await organizationTypeOn(fyo, day));
    const last = spans[spans.length - 1];
    if (last?.type === type) continue;
    if (last) last.toDate = dayBefore(day);
    spans.push({ fromDate: day, toDate, type });
  }
  return spans;
}

export interface TheirPurchases {
  invoices: string[];
  /** Without VAT, as the list has it; below zero for returns. */
  net: string;
}

/**
 * The purchase list without what a household or a landlord bought, and without
 * later returns of it. Only bills with their VAT in the cost, as all of theirs
 * have it: so no VAT that is deducted, and nothing on 1331, is left out.
 */
export async function withoutTheirPurchases(
  fyo: Fyo,
  list: VatListResult
): Promise<{ list: VatListResult; theirs: TheirPurchases | null }> {
  const none = { list, theirs: null };
  const rows = list.rows.filter((r) => r.vatInCost);
  if (!rows.length || !(await organizationTypeHistory(fyo)).length) return none;

  const dayOf = await vatDays(fyo, rows);
  const out = new Set<string>();
  for (const { invoice } of rows) {
    const day = dayOf.get(invoice);
    if (day && ownTaxpayer(await organizationTypeOn(fyo, day)))
      out.add(invoice);
  }
  if (!out.size) return none;

  const left = list.rows.filter((r) => out.has(r.invoice));
  const add = (of: VatListRow[], key: 'net' | 'vat') =>
    of.reduce((n, r) => n + units(r[key]), ZERO);
  const less = <T extends { invoices: number; net: string; vat: string }>(
    total: T,
    of: VatListRow[]
  ): T => ({
    ...total,
    invoices: total.invoices - new Set(of.map((r) => r.invoice)).size,
    net: like(total.net, units(total.net) - add(of, 'net')),
    vat: like(total.vat, units(total.vat) - add(of, 'vat')),
  });
  const { vatInCost, ...rest } = list;
  const inCost = vatInCost && less(vatInCost, left);
  return {
    list: {
      ...rest,
      rows: list.rows.filter((r) => !out.has(r.invoice)),
      byRate: list.byRate
        .map((t) =>
          less(
            t,
            left.filter((r) => r.rate === t.rate)
          )
        )
        .filter((t) => t.invoices > 0),
      total: less(list.total, left),
      ...(inCost?.invoices ? { vatInCost: inCost } : {}),
    },
    theirs: { invoices: [...out], net: like(list.total.net, add(left, 'net')) },
  };
}

const units = (x: string) => parseUnits(x) ?? ZERO;
/** Written with as many decimals as the list has. */
const like = (text: string, value: Units) =>
  formatUnits(value, text.split('.')[1]?.length ?? 0);

/** The day the VAT of each bill arose: for a return, that of its bill. */
async function vatDays(
  fyo: Fyo,
  rows: VatListRow[]
): Promise<Map<string, string | null>> {
  type Stored = {
    name: string;
    date: string;
    invoiceDate?: string | null;
    returnAgainst?: string | null;
  };
  const read = async (names: string[]) =>
    names.length
      ? ((await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
          fields: ['name', 'date', 'invoiceDate', 'returnAgainst'],
          filters: { name: ['in', names] },
        })) as Stored[])
      : [];
  const bills = await read([...new Set(rows.map((r) => r.invoice))]);
  const first = new Map(
    (await read([...new Set(bills.flatMap((b) => b.returnAgainst || []))])).map(
      (b) => [b.name, b]
    )
  );
  return new Map<string, string | null>(
    bills.map((b) => {
      const of = (b.returnAgainst && first.get(b.returnAgainst)) || b;
      return [b.name, ledgerDateToISO(of.invoiceDate || of.date)];
    })
  );
}
