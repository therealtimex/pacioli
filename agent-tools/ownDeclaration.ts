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
import { inParts } from './salesAcrossPeriods';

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
  /** All of them. */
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
  /**
   * With VAT on 33311 or 1331, so still in `list`: sales, and purchases that
   * v0.4.44 or earlier posted.
   */
  kept: TheirInvoices | null;
  /** Purchases like those that went back: apart, as they go the other way. */
  keptBack: TheirInvoices | null;
}

/**
 * A list of invoices without what a household or a landlord bought or sold,
 * and without later returns of it. Only what no VAT account has: bills with
 * their VAT in the cost, as all of theirs have it since v0.4.45, and sales
 * without VAT. So nothing on 1331 or 33311 is left out.
 */
export async function withoutTheirs(
  fyo: Fyo,
  list: VatListResult
): Promise<WithoutTheirs> {
  const none = { list, theirs: null, kept: null, keptBack: null };
  const sales = list.kind === 'sales';
  const { rows } = list;
  const own = await theirsAmong(
    fyo,
    sales ? ModelNameEnum.SalesInvoice : ModelNameEnum.PurchaseInvoice,
    rows.map((r) => r.invoice)
  );
  if (!own.size) return none;
  const taxed = new Set(
    rows.flatMap((r) =>
      !r.vatInCost && own.has(r.invoice) && units(r.vat) !== ZERO
        ? [r.invoice]
        : []
    )
  );
  const out = new Set(
    rows.flatMap((r) =>
      (sales || r.vatInCost) && own.has(r.invoice) && !taxed.has(r.invoice)
        ? [r.invoice]
        : []
    )
  );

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
          invoices: [...names],
          count: names.size,
          net: like(list.total.net, add(of, 'net')),
          vat: like(list.total.vat, add(of, 'vat')),
        }
      : null;
  };
  // A bill and a return in one period could add up to nothing.
  const ofSign = (isIt: (vat: Units) => boolean) =>
    said(
      new Set(
        [...taxed].filter((name) =>
          isIt(
            add(
              rows.filter((r) => r.invoice === name),
              'vat'
            )
          )
        )
      )
    );
  const kept = sales ? said(taxed) : ofSign((vat) => vat > ZERO);
  const keptBack = sales ? null : ofSign((vat) => vat < ZERO);
  if (!out.size) return { ...none, kept, keptBack };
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
    keptBack,
  };
}

/**
 * What bills of a household or a landlord put on the input VAT accounts
 * before a day, less what went back: v0.4.44 and earlier posted it there. The
 * company's [22] is read from these accounts, so it counts it: up to this
 * much, as a journal entry may have taken some off. Null for none.
 */
export async function theirInputVatBefore(
  fyo: Fyo,
  inputs: string[],
  fromDate: string,
  money: (n: Units) => string
): Promise<Omit<TheirInvoices, 'net'> | null> {
  const schemaName = ModelNameEnum.PurchaseInvoice;
  if (!(await organizationTypeHistory(fyo)).length) return null;
  const vatOf = new Map<string, Units>();
  for (const account of inputs)
    for (const r of (await fyo.db.getAllRaw(
      ModelNameEnum.AccountingLedgerEntry,
      {
        fields: ['debit', 'credit', 'date', 'referenceName'],
        filters: { account, referenceType: schemaName, reverted: false },
      }
    )) as Record<string, string>[]) {
      if ((ledgerDateToISO(r.date) ?? '') >= fromDate) continue;
      const before = vatOf.get(r.referenceName) ?? ZERO;
      vatOf.set(r.referenceName, before + units(r.debit) - units(r.credit));
    }
  const own = await theirsAmong(fyo, schemaName, [...vatOf.keys()]);
  const invoices = [...own].filter((name) => vatOf.get(name) !== ZERO);
  const vat = invoices.reduce((n, name) => n + vatOf.get(name)!, ZERO);
  return vat > ZERO
    ? { invoices, count: invoices.length, vat: money(vat) }
    : null;
}

const units = (x: string) => parseUnits(x) ?? ZERO;
/** Written with as many decimals as the list has. */
const like = (text: string, value: Units) =>
  formatUnits(value, text.split('.')[1]?.length ?? 0);

/** Those that a household or a landlord made, and later returns of them. */
async function theirsAmong(
  fyo: Fyo,
  schemaName: string,
  invoices: string[]
): Promise<Set<string>> {
  const changes = await organizationTypeHistory(fyo);
  const own = new Set<string>();
  if (!changes.some((c) => ownTaxpayer(c.fromType) || ownTaxpayer(c.toType)))
    return own;
  const isOwn = new Map<string, boolean>();
  for (const [name, day] of await vatDays(fyo, schemaName, invoices)) {
    if (!day) continue;
    if (!isOwn.has(day))
      isOwn.set(day, !!ownTaxpayer(await organizationTypeOn(fyo, day)));
    if (isOwn.get(day)) own.add(name);
  }
  return own;
}

/** The day of each invoice; for a return, that of the invoice it is for. */
async function vatDays(
  fyo: Fyo,
  schemaName: string,
  invoices: string[]
): Promise<Map<string, string | null>> {
  const read = async (names: string[]) =>
    (await inParts(
      fyo,
      schemaName,
      ['name', 'date', 'invoiceDate', 'returnAgainst'],
      'name',
      names
    )) as {
      name: string;
      date: string;
      invoiceDate?: string | null;
      returnAgainst?: string | null;
    }[];
  const bills = await read(invoices);
  const first = new Map(
    (await read(bills.flatMap((b) => b.returnAgainst || []))).map((b) => [
      b.name,
      b,
    ])
  );
  return new Map<string, string | null>(
    bills.map((b) => {
      const of = (b.returnAgainst && first.get(b.returnAgainst)) || b;
      return [b.name, ledgerDateToISO(of.invoiceDate || of.date)];
    })
  );
}
