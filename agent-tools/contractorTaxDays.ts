/**
 * Issue 226: when the VAT withheld for a foreign contractor was paid to the
 * State, beside the return that deducts it. The return counts it in the month in
 * which the contractor was paid. As we read the law it can be deducted from the
 * day of the tax payment on, and never without the voucher for it. No text we
 * found names the month, so an accountant has to: named here, and no figure
 * changes.
 *
 * Which payment was theirs is #390's to say (contractorTaxPaid.ts), so [22] and
 * this can't disagree. Among theirs, a payment goes to the entry that it is
 * linked to, then to the VAT of a contractor that it names, the oldest first,
 * then to the oldest that is open. The day is the payment's own, also when the tax was withheld in the books only later.
 */
import type { TaxMove, TaxParts } from './contractorTaxPaid';
import { above, least } from './contractorTaxPaid';
import { Units, ZERO } from './decimal';

export interface PaidPart {
  /** The entry that paid it. */
  entry: string;
  day: string;
  amount: Units;
  /** It names no contractor: theirs as Pacioli reads the books. */
  isRead: boolean;
}
export interface WithheldVat {
  name: string;
  date: string;
  parties: string[];
  amount: Units;
  /** Not paid yet. */
  left: Units;
  paid: PaidPart[];
}
export type PartyMove = TaxMove & {
  parties: string[];
  /** The documents of theirs that it is linked to. */
  links?: string[];
  /** Gives VAT back to the contractor: nothing was paid to the State. */
  isTakenBack?: boolean;
};

/** Each withholding with the payments that settled it. */
export function withheldPaid(
  moves: PartyMove[],
  parts: Pick<TaxParts, 'theirs' | 'own'>
): WithheldVat[] {
  const byDate = <T extends { date: string }>(rows: T[]) =>
    [...rows].sort((a, b) => a.date.localeCompare(b.date));
  const all: WithheldVat[] = byDate(moves)
    .filter((m) => m.kind === 'withheld' && m.amount > ZERO)
    .map(({ name = '', date, parties, amount }) => ({
      ...{ name, date, parties, amount, left: amount, paid: [] },
    }));
  const isTheirs = (x: WithheldVat, parties: string[]) =>
    x.parties.some((p) => parties.includes(p));
  // Taken back: from the latest of that contractor's.
  for (const m of moves) {
    const isNote = m.kind === 'withheld' && m.amount < ZERO;
    if (!isNote && !m.isTakenBack) continue;
    let rest = m.amount < ZERO ? -m.amount : m.amount;
    const latest = [...all].reverse();
    const isLinked = (x: WithheldVat) => !!m.links?.includes(x.name);
    for (const x of [
      ...latest.filter(isLinked),
      ...latest.filter((y) => !isLinked(y)),
    ]) {
      if (x.date > m.date || !isTheirs(x, m.parties)) continue;
      const part = least(rest, x.left);
      x.amount -= part;
      x.left -= part;
      rest -= part;
    }
  }
  const ownOf = new Map<string, Units>();
  for (const { name, amount } of parts.own)
    ownOf.set(name, (ownOf.get(name) ?? ZERO) + amount);
  const payments = byDate([
    ...moves
      .filter((m) => m.kind === 'named' && !m.isTakenBack)
      .map(({ name = '', date, amount, parties, links = [] }) => {
        const own = least(amount, ownOf.get(name) ?? ZERO);
        ownOf.set(name, (ownOf.get(name) ?? ZERO) - own);
        return { name, date, parties, links, rest: above(amount - own) };
      }),
    ...parts.theirs.map(({ name, date, amount }) => ({
      ...{ name, date, rest: above(amount) },
      ...{ parties: [] as string[], links: [] as string[] },
    })),
  ]);
  const settle = (p: typeof payments[number], x: WithheldVat) => {
    const amount = least(p.rest, x.left);
    if (amount <= ZERO) return;
    x.left -= amount;
    p.rest -= amount;
    const isRead = !p.parties.length;
    x.paid.push({ entry: p.name, day: p.date, amount, isRead });
  };
  // What a payment is linked to, for all of them first: one without a link
  // can't take it.
  for (const p of payments)
    all.filter((x) => p.links.includes(x.name)).forEach((x) => settle(p, x));
  for (const p of payments) {
    all.filter((x) => isTheirs(x, p.parties)).forEach((x) => settle(p, x));
    all.forEach((x) => settle(p, x));
  }
  return all.filter((x) => x.amount > ZERO);
}

export interface TaxDay {
  parties: string[];
  amount: Units;
  day: string;
  entry: string;
  isRead: boolean;
}
export interface TaxDays {
  /** In this return, and not paid by the books. */
  unpaid: Units;
  unpaidOf: string[];
  /** In this return, and paid after its period. */
  later: TaxDay[];
  /** In an earlier return, and paid in this period. */
  earlier: TaxDay[];
}

/** Under this it is rounding, not a tax that wasn't paid. */
const ROUNDING_DONG = 1000;

export function taxDaysOf(
  withheld: WithheldVat[],
  its: {
    /** The entries whose VAT this return deducts, and how much that is. */
    entries: Set<string>;
    vat: Units;
    /** Everybody whose VAT this return's contractors list covers. */
    parties: Set<string>;
    fromDate: string;
    toDate: string;
    dong: Units;
  }
): TaxDays {
  const here = withheld.filter((x) => its.entries.has(x.name));
  const sum = (rows: WithheldVat[], of: 'amount' | 'left') =>
    rows.reduce((n, x) => n + x[of], ZERO);
  const near = its.dong * BigInt(ROUNDING_DONG);
  const isTheirs = (x: WithheldVat) =>
    x.parties.some((p) => its.parties.has(p));
  // Paid to the contractor, and no entry withholds the VAT.
  const missing = its.vat - sum(here, 'amount');
  const isMissing = missing >= near;
  // Withheld by an entry of a later month, or more than the return has: which
  // part was paid when can't be told, so nothing is said of this return's.
  const isUnclear =
    missing <= -near ||
    (isMissing &&
      withheld.some(
        (x) => !its.entries.has(x.name) && x.date > its.toDate && isTheirs(x)
      ));
  const open = isUnclear ? [] : here.filter((x) => x.left > ZERO);
  const dayOf = (rows: WithheldVat[], test: (day: string) => boolean) =>
    rows.flatMap(({ parties, paid }) =>
      paid
        .filter((x) => test(x.day))
        .map(({ amount, day, entry, isRead }) => ({
          ...{ parties, amount, day, entry, isRead },
        }))
    );
  const unpaid = sum(open, 'left') + (isMissing ? missing : ZERO);
  return {
    unpaid: isUnclear ? ZERO : least(unpaid, above(its.vat)),
    unpaidOf: [
      ...new Set((isMissing ? here : open).flatMap((x) => x.parties)),
    ].sort(),
    later: isUnclear ? [] : dayOf(here, (day) => day > its.toDate),
    // The next months' returns have none of these: paid ahead isn't named.
    earlier: dayOf(
      withheld.filter(
        (x) => !its.entries.has(x.name) && x.date <= its.toDate && isTheirs(x)
      ),
      (day) => day >= its.fromDate && day <= its.toDate
    ),
  };
}
