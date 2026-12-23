/**
 * Pacioli (issue 321, task dm1): posted sales with VAT on 3331, for a day the
 * company pays VAT as a percentage of revenue (vatOnDirectSale.ts has the
 * rule and the day). Read only: nothing is corrected by itself.
 *
 * **What was already put right is taken off,** so the list becomes empty:
 * - a credit note counts with its sale;
 * - an entry linked to the sale or its credit note (`links`, issue 231) takes
 *   off what it debits to 3331, less what an entry linked to that entry
 *   credits there again.
 *
 * **A till session is one row,** without those of its sales the customer has
 * a VAT invoice for: one entry linked to any of its sales takes off the whole
 * session, as nobody makes an entry for each sale.
 *
 * What an entry credits to 3331 isn't counted: the direct method's own VAT is
 * booked there too.
 */
import type { Fyo } from 'fyo';
import type { Money } from 'pesa';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { getPeriodLock } from 'models/closing/periodLock';
import { companyToday } from 'models/companyTimeZone';
import { fiscalYearStartOn } from 'models/fiscalYear';
import { onRevenueSince } from 'models/regionalModels/vn/deliveryDay';
import type { OnRevenueSince } from 'models/regionalModels/vn/deliveryDay';
import { deliveredOnOf } from 'models/regionalModels/vn/vatCut';
import { ModelNameEnum } from 'models/types';
import { whoCannotDeductOn } from 'models/vatMethod';
import { storedCalendarDate } from 'utils/dates';
import { moneyToString } from './money';
import {
  ItemWithVat,
  itemsWithVat,
  outputVatAccounts,
  SaleVatAsk,
  vatOnSale,
} from './vatOnDirectSale';

export interface SalesVatRow {
  /** A till session's sales are one row. */
  schemaName: 'SalesInvoice' | 'TillSession';
  name: string;
  /** The day whose rule applies; a session's first. */
  date: string;
  party: string | null;
  /** VAT left on 3331, in the company's currency. */
  amount: string;
  /** Its credit notes, counted in `amount`. */
  notes: string[];
  /** Its month is closed. */
  closed: boolean;
  /** It is dated before this financial year. */
  earlierYear: boolean;
  /** The customer has a VAT invoice for it: its number. */
  issued: string | null;
  /**
   * Delivered on `date`, and invoiced after the company's VAT changed: only
   * the accountant can say which VAT it has (deliveryDay.ts `saleVatOn`).
   */
  ask: SaleVatAsk | null;
  /**
   * The change to VAT on revenue, in the year after it, when the books don't
   * know the day of delivery: goods delivered before it keep their VAT.
   */
  since: OnRevenueSince | null;
  /** A session's sales with VAT, and the one an entry can link. */
  sales?: { count: number; link: string };
}

export interface SalesVatCheck {
  rows: SalesVatRow[];
  total: string;
  /** Items sold there whose own tax still puts VAT on the next sale. */
  items: ItemWithVat[];
}

type Raw = Record<string, unknown>;
interface Sale {
  name: string;
  date: string;
  day: string;
  party: string | null;
  issued: string | null;
  till: string | null;
  linked: boolean;
  notes: string[];
  amount: Money;
  ask: SaleVatAsk | null;
  since: OnRevenueSince | null;
}
const { SalesInvoice, JournalEntry } = ModelNameEnum;
const dayOf = (v: unknown) =>
  storedCalendarDate(v as Date | string) ?? String(v ?? '').slice(0, 10);

/** What is left of `most` after taking it off `from`. */
function takeOff(from: Sale, most: Money): Money {
  if (!from.amount.gt(0) || !most.gt(0)) return most;
  const part = from.amount.lt(most) ? from.amount : most;
  from.amount = from.amount.sub(part);
  return most.sub(part);
}

/** Null for a company that isn't Vietnamese. */
export async function salesVatCheck(fyo: Fyo): Promise<SalesVatCheck | null> {
  if (!isVietnamCompany(fyo)) return null;
  const empty = { rows: [], total: moneyToString(fyo.pesa(0)), items: [] };
  const output = await outputVatAccounts(fyo);
  if (!output.size) return empty;
  const ledger = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['referenceType', 'referenceName', 'debit', 'credit'],
    filters: {
      account: ['in', [...output]],
      referenceType: ['in', [SalesInvoice, JournalEntry]],
      reverted: false,
      reverts: null,
    },
  })) as Raw[];
  const { sales, of, amounts } = await salesOn(fyo, ledger);
  const wrong = await onRevenueDays(fyo, [...sales.values()], output);
  if (!wrong.length) return empty;
  // A credit note takes back what it debits.
  for (const sale of wrong)
    for (const note of sale.notes)
      takeOff(sale, (amounts.get(note) ?? fyo.pesa(0)).neg());
  await takeEntries(fyo, ledger, wrong, of);
  const left = wrong.filter((s) => s.amount.gt(0));
  return {
    rows: await rowsOf(fyo, left),
    total: moneyToString(left.reduce((a, s) => a.add(s.amount), fyo.pesa(0))),
    items: await itemsStill(fyo, left),
  };
}

const credited = (fyo: Fyo, r: Raw) =>
  fyo.pesa(String(r.credit ?? 0)).sub(fyo.pesa(String(r.debit ?? 0)));

/** The posted sales with something on 3331; `of` also has their notes. */
async function salesOn(fyo: Fyo, ledger: Raw[]) {
  const amounts = new Map<string, Money>();
  for (const r of ledger)
    if (r.referenceType === SalesInvoice) {
      const name = String(r.referenceName);
      amounts.set(
        name,
        (amounts.get(name) ?? fyo.pesa(0)).add(credited(fyo, r))
      );
    }
  const sales = new Map<string, Sale>();
  const of = new Map<string, Sale>();
  if (!amounts.size) return { sales, of, amounts };
  const rows = (await fyo.db.getAllRaw(SalesInvoice, {
    fields: [
      'name',
      'date',
      'party',
      'returnAgainst',
      'invoiceNumber',
      'tillSession',
      'backReference',
    ],
    filters: { submitted: true, cancelled: false },
  })) as Raw[];
  for (const r of rows) {
    const name = String(r.name);
    if (r.returnAgainst || !amounts.has(name)) continue;
    const date = dayOf(r.date);
    const sale: Sale = {
      name,
      date,
      day: date,
      party: (r.party as string) || null,
      issued: (r.invoiceNumber as string) || null,
      till: (r.tillSession as string) || null,
      linked: !!r.backReference,
      notes: [],
      amount: amounts.get(name)!,
      ask: null,
      since: null,
    };
    sales.set(name, sale);
    of.set(name, sale);
  }
  for (const r of rows) {
    const sale = sales.get(String(r.returnAgainst ?? ''));
    if (!sale) continue;
    sale.notes.push(String(r.name));
    of.set(String(r.name), sale);
  }
  return { sales, of, amounts };
}

/**
 * Those whose day counts. A sale whose delivery the books or a line may know
 * is read line by line; the rest go by their date, each asked once.
 */
async function onRevenueDays(fyo: Fyo, sales: Sale[], output: Set<string>) {
  const delivered = new Set<string>();
  for (const l of (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoiceItem, {
    fields: ['parent', 'orderItem', 'description'],
  })) as Raw[])
    if (l.orderItem || deliveredOnOf(l.description))
      delivered.add(String(l.parent));
  const asked = new Map<string, boolean>();
  const changes = new Map<string, OnRevenueSince | null>();
  // A till sale is handed over as it is sold.
  const changed = async ({ date, till }: Sale) => {
    if (till) return null;
    if (!changes.has(date)) changes.set(date, await onRevenueSince(fyo, date));
    return changes.get(date)!;
  };
  const out: Sale[] = [];
  for (const s of sales) {
    if (s.linked || delivered.has(s.name)) {
      const doc = await fyo.doc.getDoc(SalesInvoice, s.name);
      const found = await vatOnSale(doc, output);
      if (!found) continue;
      if (found.amount.lt(s.amount)) s.amount = found.amount;
      s.day = found.day;
      s.ask = found.ask;
      if (found.dayUnknown && !found.ask) s.since = await changed(s);
      out.push(s);
      continue;
    }
    if (!asked.has(s.date))
      asked.set(s.date, !!(await whoCannotDeductOn(fyo, s.date)));
    if (!asked.get(s.date)) continue;
    s.since = await changed(s);
    out.push(s);
  }
  return out.sort(
    (a, b) => a.day.localeCompare(b.day) || a.name.localeCompare(b.name)
  );
}

/** Takes off what linked entries debit to 3331, by the order of the links. */
async function takeEntries(
  fyo: Fyo,
  ledger: Raw[],
  wrong: Sale[],
  of: Map<string, Sale>
) {
  const sums = new Map<string, { debit: Money; credit: Money }>();
  for (const r of ledger) {
    if (r.referenceType !== JournalEntry) continue;
    const name = String(r.referenceName);
    const at = sums.get(name) ?? { debit: fyo.pesa(0), credit: fyo.pesa(0) };
    at.debit = at.debit.add(fyo.pesa(String(r.debit ?? 0)));
    at.credit = at.credit.add(fyo.pesa(String(r.credit ?? 0)));
    sums.set(name, at);
  }
  if (!sums.size) return;
  const links = (await fyo.db.getAllRaw('JournalEntryLink', {
    fields: ['parent', 'linkedType', 'linkedName', 'idx'],
    filters: { parent: ['in', [...sums.keys()]] },
    orderBy: 'idx',
    order: 'asc',
  })) as Raw[];
  // An entry that undoes another: it links it, and credits 3331 again.
  for (const l of links) {
    const back = sums.get(String(l.parent))!;
    const undone = sums.get(String(l.linkedName));
    if (l.linkedType !== JournalEntry || !undone || undone === back) continue;
    const part = back.credit.lt(undone.debit) ? back.credit : undone.debit;
    back.credit = back.credit.sub(part);
    undone.debit = undone.debit.sub(part);
  }
  const counted = new Set(wrong);
  const linked = links.flatMap((l) => {
    const sale =
      l.linkedType === SalesInvoice ? of.get(String(l.linkedName)) : undefined;
    return sale && counted.has(sale)
      ? [{ entry: sums.get(String(l.parent))!, sale }]
      : [];
  });
  for (const { entry, sale } of linked)
    entry.debit = takeOff(sale, entry.debit);
  // The rest of its till session, but for sales with a VAT invoice.
  for (const { entry, sale } of linked)
    if (sale.till)
      for (const s of wrong)
        if (s.till === sale.till && !s.issued)
          entry.debit = takeOff(s, entry.debit);
}

async function rowsOf(fyo: Fyo, left: Sale[]): Promise<SalesVatRow[]> {
  const { lockDate } = await getPeriodLock(fyo);
  const year = await fiscalYearStartOn(fyo, await companyToday(fyo));
  const groups = new Map<string, Sale[]>();
  for (const s of left) {
    const key = JSON.stringify(s.till && !s.issued ? ['till', s.till] : s.name);
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  return [...groups.values()].map((sales) => {
    const [first] = sales;
    const session = first.issued ? null : first.till;
    return {
      schemaName: session ? 'TillSession' : 'SalesInvoice',
      name: session ?? first.name,
      date: first.day,
      party: session ? null : first.party,
      amount: moneyToString(
        sales.reduce((a, s) => a.add(s.amount), fyo.pesa(0))
      ),
      notes: sales.flatMap((s) => s.notes),
      closed: !!lockDate && sales.some((s) => s.date <= lockDate),
      earlierYear: sales.some((s) => s.date < year),
      issued: first.issued,
      ask: first.ask,
      since: first.since,
      ...(session ? { sales: { count: sales.length, link: first.name } } : {}),
    };
  });
}

/** None once the company deducts again: its items need their tax then. */
async function itemsStill(fyo: Fyo, left: Sale[]): Promise<ItemWithVat[]> {
  if (!left.length || !(await whoCannotDeductOn(fyo, await companyToday(fyo))))
    return [];
  const names = new Set(left.map((s) => s.name));
  const lines = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoiceItem, {
    fields: ['parent', 'item'],
  })) as Raw[];
  return await itemsWithVat(
    fyo,
    lines.filter((l) => names.has(String(l.parent))).map((l) => String(l.item))
  );
}
