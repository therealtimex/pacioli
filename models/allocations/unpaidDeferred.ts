/**
 * Issue 319: what an invoice put on an account for income in advance though
 * the customer hasn't paid it yet. In Vietnam that account (3387) is only for
 * money received; elsewhere an unpaid invoice there is normal, so callers ask
 * this for Vietnam only.
 *
 * - The figure: what the invoice put there × what is unpaid ÷ its total with
 *   VAT, both after its credit notes, rounded down; at most what is still there from it; never below 0.
 *   The share comes from the invoice's own currency, and no rate is read.
 * - Unpaid by a day comes from the documents, not from `outstandingAmount`,
 *   which is as of now: credit notes, payments, and entries that name the
 *   invoice. Whatever is on the other side counts, a set-off or a write-off
 *   too: the customer no longer owes it. Only a debt moved to another
 *   customer is still unpaid.
 * - Money of the customer's that names no invoice pays their open invoices,
 *   the oldest first, those on other accounts too. A charge that names none
 *   takes such money first, whatever its date.
 *
 * Reads only.
 */
import type { Fyo } from 'fyo';
import { AccountTypeEnum } from 'models/baseModels/Account/types';
import { isForeignCurrencyDoc } from 'models/baseModels/Invoice/foreignInvoice';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { getCurrencyMinorUnit, roundHalfAwayFromZero } from 'utils/currency';
import { storedCalendarDate } from 'utils/dates';
import { sourcesWithReturns } from './sourceReturns';

type Raw = Record<string, unknown>;
const SI = ModelNameEnum.SalesInvoice;

export interface InvoiceAhead {
  name: string;
  party: string;
  date: string;
  currency: string;
  /** With VAT, in `currency`. */
  total: Money;
}

/** a × b ÷ c, rounded down to the currency's smallest unit. */
function shareDown(a: Money, b: Money, c: Money, decimals: number): Money {
  const exact = a.mul(b);
  const near = roundHalfAwayFromZero(exact.div(c), decimals);
  return near.mul(c).gt(exact)
    ? near.sub(a.sub(a).add(1 / 10 ** decimals))
    : near;
}

/**
 * What part of each posted entry pays the customer's debt, as [part, whole].
 * All of it, except what only moves the debt to another customer: that part
 * is a debit on a receivable account under another name.
 */
async function paysDebt(
  fyo: Fyo,
  about: { party: string; receivable: Set<string>; asOf: string | null },
  names: string[]
): Promise<Map<string, [Money, Money] | null>> {
  const { party, receivable, asOf } = about;
  const out = new Map<string, [Money, Money] | null>();
  if (!names.length) return out;
  const live = (
    (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
      fields: ['name', 'date'],
      filters: { name: ['in', names], submitted: true, cancelled: false },
    })) as Raw[]
  )
    .filter(
      (e) => !asOf || (storedCalendarDate(e.date as string) ?? '') <= asOf
    )
    .map((e) => String(e.name));
  if (!live.length) return out;
  const zero = fyo.pesa(0);
  const sums = new Map(live.map((n) => [n, { paid: zero, moved: zero }]));
  for (const l of (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: ['parent', 'account', 'party', 'debit', 'credit'],
    filters: { parent: ['in', live] },
  })) as Raw[]) {
    if (!receivable.has(String(l.account))) continue;
    const sum = sums.get(String(l.parent))!;
    const net = fyo
      .pesa(String(l.credit || 0))
      .sub(fyo.pesa(String(l.debit || 0)));
    if (l.party === party) sum.paid = sum.paid.add(net);
    else sum.moved = sum.moved.sub(net);
  }
  for (const [name, { paid, moved }] of sums) {
    if (!paid.isPositive() || !moved.isPositive()) out.set(name, null);
    else out.set(name, [moved.lt(paid) ? paid.sub(moved) : zero, paid]);
  }
  return out;
}

/**
 * What a customer still owes on each invoice in one currency, by the end of
 * `asOf` (null: all that is posted now). `draft` counts with them.
 */
export async function unpaidByInvoice(
  fyo: Fyo,
  about: { party: string; currency: string },
  asOf: string | null,
  draft?: InvoiceAhead
): Promise<Map<string, Money>> {
  const { party, currency } = about;
  const foreign = isForeignCurrencyDoc(fyo, currency);
  const zero = fyo.pesa(0);
  const m = (v: unknown) => fyo.pesa(String(v || 0));
  const inTime = (d: unknown) =>
    !asOf || (storedCalendarDate(d as string) ?? '') <= asOf;

  const posted = (
    (await fyo.db.getAllRaw(SI, {
      fields: [
        'name',
        'date',
        'currency',
        'grandTotal',
        'baseGrandTotal',
        'returnAgainst',
      ],
      filters: { party, submitted: true, cancelled: false },
    })) as Raw[]
  ).filter((d) =>
    foreign ? d.currency === currency : !isForeignCurrencyDoc(fyo, d.currency)
  );
  const documents = posted.filter((d) => inTime(d.date));
  /** Not there yet: what was paid for them was still the customer's money. */
  const later = new Set(
    posted.filter((d) => !inTime(d.date)).map((d) => String(d.name))
  );
  /** Each document's invoice: its own, or the one it takes back. */
  const of = new Map<string, string>();
  const owed = new Map<string, Money>();
  const dates = new Map<string, string>();
  const add = (invoice: string, x: Money) =>
    owed.set(invoice, (owed.get(invoice) ?? zero).add(x));
  for (const d of documents) {
    const name = String(d.name);
    const invoice = String(d.returnAgainst || name);
    of.set(name, invoice);
    const total = m(foreign ? d.grandTotal : d.baseGrandTotal).abs();
    add(invoice, d.returnAgainst ? total.neg() : total);
    if (!d.returnAgainst)
      dates.set(name, storedCalendarDate(d.date as string) ?? '');
  }
  if (draft && !of.has(draft.name)) {
    of.set(draft.name, draft.name);
    dates.set(draft.name, draft.date);
    add(draft.name, draft.total);
  }

  /** Money that names none of these invoices. */
  let free = zero;
  const receivable = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name'],
        filters: { accountType: AccountTypeEnum.Receivable },
      })) as Raw[]
    ).map((a) => String(a.name))
  );
  const names = [...of.keys()];
  // A Payment has no amount in another currency, so it never settles such an
  // invoice (assertNotForeignInvoice).
  if (!foreign) {
    const payments = (
      (await fyo.db.getAllRaw(ModelNameEnum.Payment, {
        fields: [
          'name',
          'date',
          'account',
          'paymentAccount',
          'amount',
          'roundOff',
        ],
        filters: { party, submitted: true, cancelled: false },
      })) as Raw[]
    ).filter((p) => inTime(p.date));
    const rows = payments.length
      ? ((await fyo.db.getAllRaw(ModelNameEnum.PaymentFor, {
          fields: ['parent', 'referenceType', 'referenceName', 'amount'],
          filters: { parent: ['in', payments.map((p) => String(p.name))] },
        })) as Raw[])
      : [];
    for (const p of payments) {
      // The customer's account is credited by what they pay, debited by a refund.
      const sign = receivable.has(String(p.account))
        ? 1
        : receivable.has(String(p.paymentAccount))
        ? -1
        : 0;
      const amount = m(p.amount).abs();
      if (!sign || amount.isZero()) continue;
      let left = amount.sub(m(p.roundOff));
      for (const r of rows.filter((x) => x.parent === p.name)) {
        const own = r.referenceType === SI;
        if (own && later.has(String(r.referenceName))) continue;
        const invoice = own && of.get(String(r.referenceName));
        const paid = m(r.amount).abs();
        left = left.sub(paid);
        if (invoice) add(invoice, sign > 0 ? paid.neg() : paid);
      }
      if (sign > 0) free = free.add(left);
      else free = free.sub(left);
    }
  }

  const lines = (
    (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
      fields: [
        'parent',
        'account',
        'currency',
        'debit',
        'credit',
        'foreignDebit',
        'foreignCredit',
        'referenceType',
        'referenceName',
      ],
      filters: { party },
    })) as Raw[]
  ).filter((l) =>
    foreign
      ? l.currency === currency
      : !l.currency || !isForeignCurrencyDoc(fyo, l.currency)
  );
  const pays = await paysDebt(fyo, { party, receivable, asOf }, [
    ...new Set(lines.map((l) => String(l.parent))),
  ]);
  for (const l of lines) {
    if (!receivable.has(String(l.account))) continue;
    const part = pays.get(String(l.parent));
    if (part === undefined) continue;
    const whole = foreign
      ? m(l.foreignCredit).sub(m(l.foreignDebit))
      : m(l.credit).sub(m(l.debit));
    const net = part ? whole.mul(part[0]).div(part[1]) : whole;
    const own = l.referenceType === SI;
    if (l.referenceName && !(own && later.has(String(l.referenceName)))) {
      const invoice = own && of.get(String(l.referenceName));
      if (invoice) add(invoice, net.neg());
      continue;
    }
    free = free.add(net);
  }

  for (const [name, x] of owed)
    if (x.isNegative()) {
      free = free.sub(x);
      owed.set(name, zero);
    }
  if (free.isPositive())
    for (const name of [...owed.keys()].sort(
      (a, b) =>
        (dates.get(a) ?? '').localeCompare(dates.get(b) ?? '') ||
        a.localeCompare(b, undefined, { numeric: true })
    )) {
      const x = owed.get(name)!;
      const used = x.lt(free) ? x : free;
      owed.set(name, x.sub(used));
      free = free.sub(used);
    }
  return new Map(
    names.filter((n) => owed.has(n)).map((n) => [n, owed.get(n)!])
  );
}

/** An invoice's part of `put` that isn't paid, at most `still`. */
export function unpaidPart(
  fyo: Fyo,
  about: {
    /** What the invoice put on the account, less its credit notes. */
    put: Money;
    /** What is still there from it. */
    still: Money;
    unpaid: Money;
    total: Money;
    /** The currency `put` is in. */
    currency: string;
  }
): Money {
  const { put, still, unpaid, total } = about;
  const zero = fyo.pesa(0);
  if (!total.isPositive() || !unpaid.isPositive() || !still.isPositive())
    return zero;
  const share = shareDown(
    put,
    unpaid,
    total,
    getCurrencyMinorUnit(about.currency)?.decimals ?? 2
  );
  const least = share.lt(still) ? share : still;
  return least.isPositive() ? least : zero;
}

export interface UnpaidDeferred {
  invoice: string;
  party: string;
  account: string;
  /** Company currency. */
  amount: Money;
}

/** Of posted invoices with something still on such accounts by `asOf`. */
export async function unpaidOnDeferred(
  fyo: Fyo,
  asOf: string,
  on: { invoice: string; account: string; put: Money; still: Money }[]
): Promise<UnpaidDeferred[]> {
  const open = on.filter((x) => x.still.isPositive());
  if (!open.length) return [];
  const names = [...new Set(open.map((x) => x.invoice))];
  const invoices = new Map(
    (
      (await fyo.db.getAllRaw(SI, {
        fields: ['name', 'party', 'currency', 'grandTotal', 'baseGrandTotal'],
        filters: { name: ['in', names], submitted: true, cancelled: false },
      })) as Raw[]
    ).map((r) => [String(r.name), r])
  );
  const inTime = (d: string | null | undefined) => (d ?? '') <= asOf;
  const notes = (
    (await fyo.db.getAllRaw(SI, {
      fields: ['returnAgainst', 'date', 'grandTotal', 'baseGrandTotal'],
      filters: {
        returnAgainst: ['in', names],
        submitted: true,
        cancelled: false,
      },
    })) as Raw[]
  ).filter((r) => inTime(storedCalendarDate(r.date as string)));
  const returned = await sourcesWithReturns(fyo, SI, names);
  const company = String(fyo.singles.SystemSettings?.currency ?? '');
  const read = new Map<string, Map<string, Money>>();
  const out: UnpaidDeferred[] = [];
  for (const x of open) {
    const r = invoices.get(x.invoice);
    if (!r) continue;
    const party = String(r.party);
    const foreign = isForeignCurrencyDoc(fyo, r.currency);
    const currency = foreign ? String(r.currency) : company;
    const key = JSON.stringify([party, currency]);
    if (!read.has(key))
      read.set(key, await unpaidByInvoice(fyo, { party, currency }, asOf));
    const totalOf = (d: Raw) =>
      fyo.pesa(String((foreign ? d.grandTotal : d.baseGrandTotal) || 0)).abs();
    const off = (returned.get(x.invoice)?.(false, x.account).returns ?? [])
      .filter((n) => n.live && inTime(n.date))
      .reduce((a, n) => a.add(n.amount), fyo.pesa(0));
    const amount = unpaidPart(fyo, {
      put: x.put.sub(off),
      still: x.still,
      unpaid: read.get(key)!.get(x.invoice) ?? fyo.pesa(0),
      total: notes
        .filter((n) => n.returnAgainst === x.invoice)
        .reduce((a, n) => a.sub(totalOf(n)), totalOf(r)),
      currency: company,
    });
    if (amount.isPositive())
      out.push({ invoice: x.invoice, party, account: x.account, amount });
  }
  return out;
}
