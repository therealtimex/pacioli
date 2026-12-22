/**
 * #112 (task 112): revenue as a household business's books and threshold
 * read it, from the live ledger: the revenue accounts' (511 and what is
 * under it) credits − debits, a return reducing it.
 *
 * - `revenueVouchers`: one per document and day, with the till session of
 *   a till sale (a SalesInvoice with tillSession);
 * - `businessLineShares`: an invoice's revenue shared by what each of its
 *   lines posted to revenue, after the line's own discount (issue 217),
 *   over the business lines of their items (Item.businessLine, free text),
 *   each rounded to the company currency's minor unit (whole đồng for VND;
 *   task 112b, core-dev-2's S3-1), the last line taking what rounding
 *   leaves, so the shares add up to the voucher exactly;
 * - `tillSales`: the till's posted sales read from the documents (each
 *   submitted, live till invoice's net total at its rate), not the ledger,
 *   for the book's tie.
 */
import { inBooks } from 'models/baseModels/Invoice/bookRate';
import type { Fyo } from 'fyo';
import { Money } from 'pesa';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { closingEntryNamesForStatements } from 'models/statements/closingEntries';
import { ModelNameEnum } from 'models/types';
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

const isOnAccounts = (code: string | null, accounts: string[]) =>
  !!code && accounts.some((a) => code.startsWith(a));

/**
 * Issue 217: what each line of a discounted invoice left on the revenue
 * accounts, by row name, from the figures its posting used
 * (Invoice.getPostedLineAmounts with the discounting and the tax base it
 * posted with), signed as the lines are (a return's are negative).
 *
 * In Vietnam a discount before tax, a line's own and its share of the
 * invoice's, is already off the line's amount there. One after tax is posted
 * on its own row: it comes off here only when that row is on these accounts.
 */
async function postedRevenueOf(
  fyo: Fyo,
  name: string,
  isRevenue: (account: string) => boolean
): Promise<Map<string, Money>> {
  const invoice = (await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, name, {
    skipDocumentCache: true,
  })) as Invoice;
  const state = await invoice.loadTaxBase();
  const posted = invoice.getPostedLineAmounts();
  const discountAccount =
    invoice.discountAccount ||
    (fyo.singles.AccountingSettings?.discountAccount as string | undefined);
  const ownRow =
    !posted.discount.isZero() &&
    !!discountAccount &&
    isRevenue(discountAccount);
  return new Map(
    (invoice.items ?? []).map((item, i) => {
      const amount = posted.lines[i];
      if (!ownRow) return [item.name!, amount];
      const off =
        state.way === 'spread'
          ? state.lines[i].afterTaxExTax.abs()
          : invoice.getDiscountAmount(item).abs();
      return [
        item.name!,
        amount.isNegative() ? amount.add(off) : amount.sub(off),
      ];
    })
  );
}

/**
 * Each voucher's revenue by business line: an invoice's lines (those on the
 * revenue accounts; all its lines when none is) by their items' lines,
 * shared by what each line posted (issue 217: after its own discount);
 * anything else is one share with no line.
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
    { name: string; item: string; amount: Money; account: string }[]
  >();
  const discounted = new Set<string>();
  const isSet = (v: unknown) => !!v && Number(v) !== 0;
  if (invoices.length) {
    for (const r of (await fyo.db.getAllRaw('SalesInvoice', {
      fields: ['name', 'discountPercent', 'discountAmount'],
      filters: { name: ['in', invoices] },
    })) as Record<string, unknown>[])
      if (isSet(r.discountPercent) || isSet(r.discountAmount))
        discounted.add(String(r.name));
    for (const r of (await fyo.db.getAllRaw('SalesInvoiceItem', {
      fields: [
        'name',
        'parent',
        'item',
        'amount',
        'account',
        'idx',
        'itemDiscountPercent',
        'itemDiscountAmount',
      ],
      filters: { parent: ['in', invoices] },
      orderBy: 'idx',
      order: 'asc',
    })) as Record<string, unknown>[]) {
      const parent = String(r.parent);
      if (isSet(r.itemDiscountPercent) || isSet(r.itemDiscountAmount))
        discounted.add(parent);
      linesOf.set(parent, [
        ...(linesOf.get(parent) ?? []),
        {
          name: String(r.name),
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
    const isRevenue = (account: string) =>
      isOnAccounts(code(account), accounts);
    const onRevenue = all.filter((l) => isRevenue(l.account));
    let lines = onRevenue.length ? onRevenue : all;
    // One business line takes it all, whatever the discounts.
    const several = new Set(lines.map((l) => lineOfItem.get(l.item))).size > 1;
    if (several && discounted.has(v.referenceName)) {
      const posted = await postedRevenueOf(fyo, v.referenceName, isRevenue);
      lines = lines.map((l) => ({
        ...l,
        amount: posted.get(l.name) ?? l.amount,
      }));
    }
    lines = lines.filter((l) => !l.amount.isZero());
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
    total = total.add(
      inBooks(fyo.pesa((r.netTotal as string | number) ?? 0), rate)
    );
    invoices.push(String(r.name));
  }
  return { total, invoices };
}

function dateString(v: unknown): string {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v ?? '').slice(0, 10);
}
