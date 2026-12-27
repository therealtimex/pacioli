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

/** Invoices of a household or a landlord, and later returns of them. */
export interface TheirInvoices {
  /** The first ones; `count` is how many there are. */
  invoices: string[];
  count: number;
  /** As the list has them; below zero for returns. */
  net: string;
  vat: string;
}

export interface WithoutTheirs {
  list: VatListResult;
  /** Not in `list`. */
  theirs: TheirInvoices | null;
  /** Sales with VAT: still in `list`, as the ledger has it on 33311. */
  kept: TheirInvoices | null;
}

const NAMED = 20;

/**
 * A list of invoices without what a household or a landlord bought or sold,
 * and without later returns of it. Only what no VAT account has: bills with
 * their VAT in the cost, as all of theirs have it, and sales without VAT. So
 * nothing on 1331 or 33311 is left out.
 */
export async function withoutTheirs(
  fyo: Fyo,
  list: VatListResult
): Promise<WithoutTheirs> {
  const none = { list, theirs: null, kept: null };
  const sales = list.kind === 'sales';
  const rows = list.rows.filter((r) => sales || r.vatInCost);
  if (!rows.length || !(await organizationTypeHistory(fyo)).length) return none;

  const dayOf = await vatDays(
    fyo,
    sales ? ModelNameEnum.SalesInvoice : ModelNameEnum.PurchaseInvoice,
    rows
  );
  const own = new Set<string>();
  for (const [invoice, day] of dayOf)
    if (day && ownTaxpayer(await organizationTypeOn(fyo, day)))
      own.add(invoice);
  const taxed = new Set(
    rows.flatMap((r) =>
      sales && own.has(r.invoice) && units(r.vat) !== ZERO ? [r.invoice] : []
    )
  );
  const out = new Set([...own].filter((invoice) => !taxed.has(invoice)));
  if (!own.size) return none;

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
  const said = (names: Set<string>): TheirInvoices | null => {
    const of = list.rows.filter((r) => names.has(r.invoice));
    return names.size
      ? {
          invoices: [...names].slice(0, NAMED),
          count: names.size,
          net: like(list.total.net, add(of, 'net')),
          vat: like(list.total.vat, add(of, 'vat')),
        }
      : null;
  };
  const kept = said(taxed);
  if (!out.size) return { ...none, kept };
  const { vatInCost, ...rest } = list;
  const inCost = vatInCost && less(vatInCost, left);
  return {
    list: {
      ...rest,
      rows: list.rows.filter((r) => !out.has(r.invoice)),
      recounted: list.recounted?.filter((r) => !out.has(r.invoice)),
      splitAnew: list.splitAnew?.filter((r) => !out.has(r.invoice)),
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
    theirs: said(out),
    kept,
  };
}

const units = (x: string) => parseUnits(x) ?? ZERO;
/** Written with as many decimals as the list has. */
const like = (text: string, value: Units) =>
  formatUnits(value, text.split('.')[1]?.length ?? 0);

/** The day of each invoice; for a return, that of the invoice it is for. */
async function vatDays(
  fyo: Fyo,
  schemaName: string,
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
      ? ((await fyo.db.getAllRaw(schemaName, {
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
