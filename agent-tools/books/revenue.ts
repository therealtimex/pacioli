/**
 * #112 (task 112): revenue as a household business's books and threshold
 * read it, from the live ledger: the revenue accounts' (511 and what is
 * under it) credits − debits, a return reducing it.
 *
 * - `revenueVouchers`: one per document and day, with the till session of
 *   a till sale (a SalesInvoice with tillSession);
 * - `businessLineShares`: an invoice's revenue shared by its lines' amounts
 *   over the business lines of their items (Item.businessLine, free text),
 *   each rounded to the company currency's minor unit (whole đồng for VND;
 *   task 112b, core-dev-2's S3-1), the last line taking what rounding
 *   leaves, so the shares add up to the voucher exactly;
 * - `tillSales`: the till's posted sales read from the documents (each
 *   submitted, live till invoice's net total at its rate), not the ledger,
 *   for the book's tie.
 */
import type { Fyo } from 'fyo';
import { Money } from 'pesa';
import { closingEntryNamesForStatements } from 'models/statements/closingEntries';
import { LedgerEntry } from 'reports/types';
import { getCurrencyMinorUnit } from 'utils/currency';
import { companyCurrency } from '../helpers';
import { formAccountNumbers } from '../forms/validate';
import { ledgerRows } from '../tools/statements';

export const NO_BUSINESS_LINE = '(chưa phân ngành nghề)';

export interface RevenueVoucher {
  date: string;
  referenceType: string;
  referenceName: string;
  party: string;
  /** Credits − debits on the revenue accounts. */
  net: Money;
  /** The till session of a till sale; null otherwise. */
  tillSession: string | null;
}

const dayOf = (e: LedgerEntry) => e.date!.toISOString().slice(0, 10);

/** Each account's code (its own or its nearest ancestor's). */
export async function accountCodes(
  fyo: Fyo
): Promise<(name: string) => string | null> {
  const rows = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name', 'accountNumber', 'parentAccount'],
    })) as Record<string, unknown>[]
  ).map((a) => ({
    name: String(a.name),
    accountNumber: (a.accountNumber as string) || null,
    parentAccount: (a.parentAccount as string) || null,
  }));
  const codes = formAccountNumbers(rows);
  return (name: string) => codes.get(name) ?? null;
}

/**
 * The revenue of fromDate..toDate (both inclusive; fromDate undefined:
 * from the start), one voucher per document and day, in date order; a
 * document whose revenue rows net to zero is left out. Closing entries
 * (a Closing Entry, or a close through TT133's 911) are not revenue: they
 * are left out by the P&L's rule (closingEntryNamesForStatements; verifier
 * v1 S2).
 */
export async function revenueVouchers(
  fyo: Fyo,
  fromDate: string | undefined,
  toDate: string,
  accounts: string[] = ['511']
): Promise<RevenueVoucher[]> {
  const code = await accountCodes(fyo);
  const closes = await closingEntryNamesForStatements(fyo);
  const rows = (await ledgerRows(fyo, {}, undefined, toDate)).filter((e) => {
    if (fromDate && dayOf(e) < fromDate) return false;
    if (closes.has(e.referenceName)) return false;
    const c = code(e.account);
    return !!c && accounts.some((a) => c.startsWith(a));
  });
  const byVoucher = new Map<string, RevenueVoucher>();
  for (const e of rows) {
    const k = `${dayOf(e)}\u0000${e.referenceType}\u0000${e.referenceName}`;
    const v = byVoucher.get(k) ?? {
      date: dayOf(e),
      referenceType: e.referenceType,
      referenceName: e.referenceName,
      party: e.party || '',
      net: fyo.pesa(0),
      tillSession: null,
    };
    v.net = v.net.add(e.credit ?? 0).sub(e.debit ?? 0);
    byVoucher.set(k, v);
  }
  const out = [...byVoucher.values()].filter((v) => !v.net.isZero());
  const invoices = out
    .filter((v) => v.referenceType === 'SalesInvoice')
    .map((v) => v.referenceName);
  if (invoices.length) {
    const sessions = new Map(
      (
        (await fyo.db.getAllRaw('SalesInvoice', {
          fields: ['name', 'tillSession'],
          filters: { name: ['in', invoices] },
        })) as Record<string, unknown>[]
      ).map((r) => [String(r.name), (r.tillSession as string) || null])
    );
    for (const v of out)
      if (v.referenceType === 'SalesInvoice')
        v.tillSession = sessions.get(v.referenceName) ?? null;
  }
  return out.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.referenceType.localeCompare(b.referenceType) ||
      a.referenceName.localeCompare(b.referenceName)
  );
}

/**
 * Each voucher's revenue by business line: an invoice's lines (those on the
 * revenue accounts; all its lines when none is) by their items' lines,
 * shared by the lines' amounts; anything else is one share with no line.
 */
export async function businessLineShares(
  fyo: Fyo,
  vouchers: RevenueVoucher[],
  accounts: string[] = ['511']
): Promise<Map<RevenueVoucher, { line: string; net: Money }[]>> {
  const out = new Map<RevenueVoucher, { line: string; net: Money }[]>();
  const invoices = [
    ...new Set(
      vouchers
        .filter((v) => v.referenceType === 'SalesInvoice')
        .map((v) => v.referenceName)
    ),
  ];
  const linesOf = new Map<
    string,
    { item: string; amount: Money; account: string }[]
  >();
  if (invoices.length) {
    for (const r of (await fyo.db.getAllRaw('SalesInvoiceItem', {
      fields: ['parent', 'item', 'amount', 'account', 'idx'],
      filters: { parent: ['in', invoices] },
      orderBy: 'idx',
      order: 'asc',
    })) as Record<string, unknown>[]) {
      const parent = String(r.parent);
      linesOf.set(parent, [
        ...(linesOf.get(parent) ?? []),
        {
          item: String(r.item ?? ''),
          amount: fyo.pesa((r.amount as string | number) ?? 0),
          account: String(r.account ?? ''),
        },
      ]);
    }
  }
  const items = [
    ...new Set(
      [...linesOf.values()]
        .flat()
        .map((l) => l.item)
        .filter(Boolean)
    ),
  ];
  const lineOfItem = new Map<string, string>();
  if (items.length)
    for (const r of (await fyo.db.getAllRaw('Item', {
      fields: ['name', 'businessLine'],
      filters: { name: ['in', items] },
    })) as Record<string, unknown>[]) {
      const line = String(r.businessLine ?? '').trim();
      if (line) lineOfItem.set(String(r.name), line);
    }
  const code = await accountCodes(fyo);
  // task 112b (core-dev-2's S3-1): a share is in the currency's minor unit.
  const decimals = getCurrencyMinorUnit(companyCurrency(fyo))?.decimals ?? 2;
  for (const v of vouchers) {
    const all =
      v.referenceType === 'SalesInvoice'
        ? linesOf.get(v.referenceName) ?? []
        : [];
    const onRevenue = all.filter((l) => {
      const c = code(l.account);
      return !!c && accounts.some((a) => c.startsWith(a));
    });
    const lines = (onRevenue.length ? onRevenue : all).filter(
      (l) => !l.amount.isZero()
    );
    const total = lines.reduce((a, l) => a.add(l.amount), fyo.pesa(0));
    if (!lines.length || total.isZero()) {
      out.set(v, [{ line: NO_BUSINESS_LINE, net: v.net }]);
      continue;
    }
    const byLine = new Map<string, Money>();
    let given = fyo.pesa(0);
    lines.forEach((l, i) => {
      const share =
        i === lines.length - 1
          ? v.net.sub(given)
          : v.net.mul(l.amount.float).div(total.float).round(decimals);
      given = given.add(share);
      const line = lineOfItem.get(l.item) ?? NO_BUSINESS_LINE;
      byLine.set(line, (byLine.get(line) ?? fyo.pesa(0)).add(share));
    });
    out.set(
      v,
      [...byLine].map(([line, net]) => ({ line, net }))
    );
  }
  return out;
}

/**
 * The till's sales from the documents: each submitted, live SalesInvoice
 * with a till session dated fromDate..toDate, its net total (before tax;
 * a return's is negative) at its exchange rate.
 */
export async function tillSales(
  fyo: Fyo,
  fromDate: string,
  toDate: string
): Promise<{ total: Money; invoices: string[] }> {
  const rows = (await fyo.db.getAllRaw('SalesInvoice', {
    fields: ['name', 'date', 'netTotal', 'exchangeRate', 'tillSession'],
    filters: {
      submitted: true,
      cancelled: false,
      date: ['>=', fromDate],
    },
  })) as Record<string, unknown>[];
  let total = fyo.pesa(0);
  const invoices: string[] = [];
  for (const r of rows) {
    if (!r.tillSession) continue;
    const d = dateString(r.date);
    if (d < fromDate || d > toDate) continue;
    const rate = Number(r.exchangeRate ?? 1) || 1;
    total = total.add(fyo.pesa((r.netTotal as string | number) ?? 0).mul(rate));
    invoices.push(String(r.name));
  }
  return { total, invoices };
}

function dateString(v: unknown): string {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v ?? '').slice(0, 10);
}
