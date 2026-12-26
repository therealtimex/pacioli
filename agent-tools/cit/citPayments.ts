/**
 * Issue 400: what an entry pays of the corporate tax on 3334, whatever else is
 * in it. One rule for get_cit_quarters (and so the annual return) and the tax
 * calendar. What it can't tell is left out and named, never dropped.
 */
import type { Fyo } from 'fyo';
import { Units, ZERO } from '../decimal';
import {
  AccountKinds,
  inDayOrder,
  moneyOut,
  onlyAgainst,
  TaxDoc,
} from '../tools/taxLedger';

/** Why an entry, or a part of it, isn't counted. */
export type LeftOut =
  | 'opening'
  | 'reduced'
  | 'contractors'
  | 'notFromBank'
  | 'moneyIn'
  | 'against'
  | 'nothingToTakeBack'
  | 'notSetAside';

export interface PaymentRead {
  /** What it pays of the tax. */
  paid: Units;
  /** What it takes off the account beyond that, and why it isn't counted. */
  rest: Units;
  reason?: LeftOut;
  /** Credits of the entry that aren't money, and their accounts. */
  against: Units;
  accounts: string[];
}

/** A part of the tax was set off against input VAT: that is VAT's own. */
const inputVat = (kinds: AccountKinds, a: string) =>
  (kinds.numbers.get(a) ?? '').startsWith('133');
const vatPayable = (kinds: AccountKinds, a: string) =>
  (kinds.numbers.get(a) ?? '').startsWith('3331');

/**
 * An entry that takes tax off the account (`owed` below 0). `held`: tax was
 * booked that may be a foreign contractor's and nobody has said which payments
 * are the contractors', so only an entry with money alone counts, as before
 * (an exchange difference on that money is no other line).
 */
export function paymentIn(
  doc: TaxDoc,
  kinds: AccountKinds,
  held: boolean
): PaymentRead {
  const taken = -doc.owed;
  const out = moneyOut(doc, kinds.money);
  const credits = [...doc.other].filter(
    ([a, v]) => v < ZERO && !kinds.money.has(a) && !doc.exchange.has(a)
  );
  const sumOf = (test: (a: string) => boolean, sign: 1 | -1) =>
    [...doc.other].reduce(
      (n, [a, v]) =>
        test(a) && (sign === 1 ? v > ZERO : v < ZERO)
          ? n + (sign === 1 ? v : -v)
          : n,
      ZERO
    );
  const vatOff = sumOf((a) => inputVat(kinds, a), -1);
  const vatPaid = sumOf((a) => vatPayable(kinds, a), 1);
  const setOff = vatOff < vatPaid ? vatOff : vatPaid;
  const against = credits.reduce((n, [, v]) => n - v, ZERO) - setOff;
  const accounts = credits
    .map(([a]) => a)
    .filter((a) => vatOff > setOff || !inputVat(kinds, a));
  const none = (reason: LeftOut): PaymentRead => ({
    paid: ZERO,
    rest: taken,
    reason,
    against,
    accounts,
  });
  if (doc.opening) return none('opening');
  if (credits.some(([a]) => kinds.citExpense.has(a))) return none('reduced');
  if (out === ZERO) return none('notFromBank');
  if (out < ZERO) return none('moneyIn');
  if (held && !onlyAgainst(doc, new Set([...kinds.money, ...doc.exchange])))
    return none('contractors');
  // Certain is what no other credit can stand for.
  const certain = taken > against ? taken - against : ZERO;
  const paid = out >= taken ? taken : certain;
  return {
    paid,
    rest: taken - paid,
    ...(paid < taken ? { reason: 'against' as const } : {}),
    against,
    accounts,
  };
}

/**
 * Money that comes back on the account: tax repaid, or a payment sent back.
 * As with a payment, only what no other line of the entry can stand for.
 */
export function moneyBackIn(doc: TaxDoc, kinds: AccountKinds): Units {
  const back = -moneyOut(doc, kinds.money);
  if (
    doc.owed <= ZERO ||
    back <= ZERO ||
    doc.opening ||
    doc.payableParties.size ||
    [...doc.other].some(([a, v]) => v !== ZERO && kinds.citExpense.has(a))
  )
    return ZERO;
  if (back >= doc.owed) return doc.owed;
  const others = [...doc.other].reduce(
    (n, [a, v]) =>
      v > ZERO && !kinds.money.has(a) && !doc.exchange.has(a) ? n + v : n,
    ZERO
  );
  return doc.owed > others ? doc.owed - others : ZERO;
}

/**
 * Tax booked on the account that may be a foreign contractor's: anything but
 * tax set aside against 821, an opening balance or money that came back.
 */
export const maybeContractors = (doc: TaxDoc, kinds: AccountKinds) =>
  doc.owed > ZERO &&
  !doc.opening &&
  !onlyAgainst(doc, kinds.citExpense) &&
  moneyBackIn(doc, kinds) === ZERO;

/**
 * Whether a payment of `date` may be for tax booked on `booked`: from the last
 * quarter of the year before it to the end of its month, as such tax is paid
 * within weeks and is sometimes booked after that. It goes by the payment's
 * own date, whichever year is read.
 */
export const mayPay = (date: string, booked: string) =>
  booked >= `${Number(date.slice(0, 4)) - 1}-10-01` &&
  booked.slice(0, 7) <= date.slice(0, 7);

export interface Paid {
  name: string;
  date: string;
  amount: Units;
}
export interface Back extends Paid {
  /** The entries its links name. */
  links: string[];
  /** When they name a payment of an earlier year: how much is of such a year. */
  earlier?: Units;
}

/**
 * Money that came back, taken off what was paid: first a balance overpaid on
 * 1 January, then the payment the entry's links name, then the latest before
 * it. What is of an earlier year's payment is never taken off these. Returns
 * what each payment is left with, and by which entries; `opening` is what came
 * off that balance, and `beyond` what no payment stood for.
 */
export function takeBack(payments: Paid[], backs: Back[], overpaid: Units) {
  const left = new Map(payments.map((p) => [p.name, p.amount]));
  const by = new Map<string, Paid[]>();
  const beyond: Paid[] = [];
  const opening: Paid[] = [];
  let over = overpaid > ZERO ? overpaid : ZERO;
  for (const back of [...backs].sort(inDayOrder)) {
    let rest = back.amount;
    // What the year before put on this year's payments isn't off the balance.
    const most = back.earlier ?? rest;
    const first = [rest, over, most].reduce((a, b) => (b < a ? b : a));
    over -= first;
    rest -= first;
    if (first > ZERO)
      opening.push({ name: back.name, date: back.date, amount: first });
    const aside = (back.earlier ?? first) - first;
    rest -= aside;
    const before = payments
      .filter((p) => p.date <= back.date)
      .sort(inDayOrder)
      .reverse();
    for (const p of [
      ...before.filter((x) => back.links.includes(x.name)),
      ...before.filter((x) => !back.links.includes(x.name)),
    ]) {
      const has = left.get(p.name) ?? ZERO;
      const take = rest < has ? rest : has;
      if (take <= ZERO) continue;
      left.set(p.name, has - take);
      by.set(p.name, [
        ...(by.get(p.name) ?? []),
        { name: back.name, date: back.date, amount: take },
      ]);
      rest -= take;
    }
    if (rest + aside > ZERO)
      beyond.push({ name: back.name, date: back.date, amount: rest + aside });
  }
  return { left, by, opening, beyond };
}

/** The journal entries that a journal entry's links name (issue 231). */
export const linkedEntries = async (fyo: Fyo, name: string) =>
  (
    (await fyo.db.getAllRaw('JournalEntryLink', {
      fields: ['linkedType', 'linkedName'],
      filters: { parent: name },
    })) as { linkedType: string; linkedName: string }[]
  )
    .filter((l) => l.linkedType === 'JournalEntry')
    .map((l) => l.linkedName);

/** The reason in words, for an agent. */
export function leftOutWords(
  reason: LeftOut,
  accounts: string[],
  code: string
): string {
  switch (reason) {
    case 'opening':
      return 'an opening entry says what was owed, not what was paid';
    case 'reduced':
      return 'it also takes corporate tax off 821, so the part that was paid isn’t clear';
    case 'contractors':
      return `it has other lines, and ${code} holds tax that isn’t against 821, which may be a foreign contractor’s; nobody has said which payments are the contractors’ (fctPayments; the owner can say it on the CIT quarters page)`;
    case 'notFromBank':
      return `it isn’t from bank or cash${
        accounts.length ? `, but from ${accounts.join(', ')}` : ''
      }`;
    case 'moneyIn':
      return 'more money came in than left in this entry';
    case 'against':
      return `it stands against ${accounts.join(', ')}, not money`;
    case 'nothingToTakeBack':
      return 'money came back, and no payment before it is that large';
    case 'notSetAside':
      return `it adds to ${code}, but not against 821`;
  }
}

/** What stands beside an amount to pay for an entry that isn't counted. */
export const leftOutSentence = (
  row: { name: string; date: string; amount: string; side: string },
  why: string,
  code: string,
  part: boolean
) =>
  row.side === 'debit'
    ? `${row.name} of ${row.date} took ${row.amount} đồng off ${code}${
        part ? ' that' : ' and'
      } isn’t counted as a payment: ${why}. Look at the payment slip before paying.`
    : `${row.name} of ${row.date} put ${row.amount} đồng on ${code} and isn’t counted: ${why}. More can be to pay than shown.`;
