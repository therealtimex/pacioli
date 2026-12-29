/**
 * Issue 453: a payment of a foreign invoice entered after the year-end rates,
 * but dated before them (or on their day: they measure what is open at its
 * end). It takes from the invoice at the rate those rates left it at. The
 * difference from the payment's own rate then holds two things: the payment's
 * own gain or loss, by the rate that the invoice had on its day, and the part
 * of the rates that isn't due any more. That part goes back off the account
 * the rates used, on a line of its own: in Vietnam the two are taxed
 * differently.
 */
import type { Fyo } from 'fyo';
import { fiscalYearOf } from 'models/fiscalYear';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { roundHalfAwayFromZero } from 'utils/currency';
import { storedCalendarDate } from 'utils/dates';
import { toBooks } from '../Invoice/bookRate';

type Raw = Record<string, unknown>;
type Rates = Record<string, string | { receivable: string; payable: string }>;

export interface RatesPart {
  /** The gain or loss account that the rates used. */
  account: string;
  /** Gain positive: below 0 takes a gain of the rates back. */
  gain: Money;
  /** The day of the last of these rates. */
  day: string;
}

export interface RatesOnInvoice {
  name: string;
  day: string;
  account: string;
  rate: string;
  /** Of a financial year after the payment's. */
  isLaterYear: boolean;
}

/** Posted rates of `date` or later with a line on the invoice, in order. */
export async function ratesSince(
  fyo: Fyo,
  invoice: { schemaName: string; name: string; currency: string },
  date: string
): Promise<{ since: RatesOnInvoice[]; before: string } | null> {
  const { JournalEntry, JournalEntryAccount, AccountingLedgerEntry } =
    ModelNameEnum;
  const named = (await fyo.db.getAllRaw(JournalEntryAccount, {
    fields: ['parent'],
    filters: {
      referenceType: invoice.schemaName,
      referenceName: invoice.name,
      fxAdjustment: true,
    },
  })) as Raw[];
  if (!named.length) return null;
  const entries = (await fyo.db.getAllRaw(JournalEntry, {
    fields: ['name', 'date', 'revaluationBasis'],
    filters: {
      name: ['in', [...new Set(named.map((l) => String(l.parent)))]],
      submitted: true,
      cancelled: false,
    } as never,
  })) as Raw[];
  const side =
    invoice.schemaName === ModelNameEnum.SalesInvoice
      ? 'receivable'
      : 'payable';
  const all: (RatesOnInvoice & { at: string })[] = [];
  for (const e of entries) {
    const name = String(e.name);
    const day = storedCalendarDate(e.date as string) ?? '';
    const given = ratesOf(e.revaluationBasis)?.[invoice.currency];
    const rate = typeof given === 'object' ? given[side] : given;
    // Not made by Pacioli's rates: what it did to the invoice isn't known.
    if (!rate) return null;
    const rows = (await fyo.db.getAllRaw(AccountingLedgerEntry, {
      fields: ['created'],
      filters: { referenceName: name },
    })) as Raw[];
    const at = rows.map((r) => new Date(String(r.created)).toISOString());
    all.push({
      name,
      day,
      rate: String(rate),
      account: await resultAccountOf(fyo, name),
      isLaterYear: false,
      at: at.sort()[0] ?? '',
    });
  }
  const key = (r: { day: string; at: string }) => `${r.day} ${r.at}`;
  all.sort((a, b) => (key(a) < key(b) ? -1 : 1));
  const since = all.filter((r) => r.day >= date);
  if (!since.length) return null;
  const { end } = await fiscalYearOf(fyo, date);
  for (const r of since) r.isLaterYear = r.day > end;
  const earlier = all.filter((r) => r.day < date).pop();
  const own = await fyo.getValue(
    invoice.schemaName,
    invoice.name,
    'exchangeRate'
  );
  return { since, before: earlier?.rate ?? String(own) };
}

function ratesOf(basis: unknown): Rates | null {
  try {
    return (JSON.parse(String(basis)) as { rates?: Rates }).rates ?? null;
  } catch {
    return null;
  }
}

/**
 * The account that took the net of the rates; '' with a net of 0. The one they
 * went through (4131) comes to 0 in the entry. It isn't read from the settings,
 * which can name another by now.
 */
async function resultAccountOf(fyo: Fyo, entry: string): Promise<string> {
  const lines = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: ['account', 'debit', 'credit', 'fxAdjustment'],
    filters: { parent: entry },
  })) as Raw[];
  const net = new Map<string, Money>();
  for (const l of lines) {
    if (Number(l.fxAdjustment)) continue;
    const account = String(l.account);
    net.set(
      account,
      (net.get(account) ?? fyo.pesa(0))
        .add(String(l.credit ?? 0))
        .sub(String(l.debit ?? 0))
    );
  }
  return [...net].find(([, sum]) => !sum.isZero())?.[0] ?? '';
}

/**
 * What of the open invoice wasn't in those rates: a payment that was entered
 * before them, and cancelled after them, brought it back at the rate it had
 * taken it. Null where the invoice stands wholly at the rates, or at an amount
 * that this doesn't explain.
 */
export function cameBack(
  { since, before }: { since: RatesOnInvoice[]; before: string },
  open: { foreign: Money; base: Money },
  decimals: { books: number; foreign: number }
): { units: Money; rate: string; ratesAt: string } | null {
  const ratesAt = since[since.length - 1].rate;
  const foreign = open.foreign.abs();
  const all = toBooks(foreign, ratesAt, decimals.books);
  const none = toBooks(foreign, before, decimals.books);
  const step = all.sub(none);
  const short = all.sub(open.base.abs());
  const slack = foreign
    .mul(0)
    .add(since.length + 1)
    .div(10 ** decimals.books);
  if (step.abs().lte(slack) || short.abs().lte(slack)) return null;
  const units = roundHalfAwayFromZero(
    foreign.mul(short).div(step),
    decimals.foreign
  );
  if (!units.isPositive() || units.isZero() || units.gt(foreign)) return null;
  return { units, rate: before, ratesAt };
}

/**
 * What a payment of `amount` takes back of those rates, by account. `posted`
 * is what it takes from the invoice; where the rates don't explain it, null.
 */
export function partsOf(
  { since, before }: { since: RatesOnInvoice[]; before: string },
  {
    amount,
    posted,
    isReceivable,
    decimals,
    accountOf,
  }: {
    amount: Money;
    posted: Money;
    isReceivable: boolean;
    decimals: number;
    accountOf: (isGain: boolean) => string;
  }
): RatesPart[] | null {
  const at = (rate: string) => toBooks(amount, rate, decimals);
  const parts = new Map<string, RatesPart>();
  let last = before;
  for (const { rate, account, day } of since) {
    const more = at(rate).sub(at(last));
    last = rate;
    if (more.isZero()) continue;
    // The rates' gain on this part goes back: a gain here is below 0.
    const gain = isReceivable ? more.neg() : more;
    const to = account || accountOf(gain.isNegative());
    const has = parts.get(to);
    parts.set(to, { account: to, day, gain: has ? has.gain.add(gain) : gain });
  }
  const unit = amount
    .mul(0)
    .add(1)
    .div(10 ** decimals);
  const isExplained = at(last)
    .sub(posted)
    .abs()
    .lte(unit.mul(2 * (since.length + 1)));
  if (!isExplained) return null;
  return [...parts.values()].filter((p) => !p.gain.isZero());
}
