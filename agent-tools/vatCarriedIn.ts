/**
 * [22] of the VAT return from the books. It is [43] of the return before, and the
 * books are only a way to find it: 1331 less 33311, where foreign contractors'
 * VAT can be that no return deducts, and where some can be missing that one
 * did (contractorVatOff1331.ts, which the tax calendar counts by as well).
 *
 * - The VAT of a contractor's bill comes off while it is on 1331.
 * - The VAT withheld, which the returns deduct, is added while no entry has put
 *   it on 1331. That makes [22] higher than the books, so the return says how
 *   much it is, for whom and from which months.
 * - What an entry took off 1331 in the period into money, a receivable or
 *   another tax was asked for on an earlier return, whose [43] is without it.
 *   But an entry can be this return's own refund, [42]: then it stays.
 */
import type { Fyo } from 'fyo';
import { least, above } from './contractorTaxPaid';
import {
  contractorVatOff1331,
  UnnamedVatEntry,
  vatRefunds,
  WithheldMove,
} from './contractorVatOff1331';
import { parseUnits, Units, ZERO } from './decimal';
import { RecordedBeside, recordedWords } from './vat/recordedAs';
import { VAT_UNPAID_BEFORE } from './vatReturnChanges';
import { namedDocuments } from './vatReturnSides';
import type { BillLeftOut } from './vatContractorBills';

export interface AddedVat {
  party: string;
  amount: Units;
  /** When it was withheld: what is not booked yet, the oldest booked first. */
  months: string[];
}

export interface WithheldDeducted {
  /** Whether a return deducts what is withheld for them on that day. */
  deducts: (party: string, day: string) => boolean;
  /** The first day of the returns this goes by. */
  from: string;
  /** It is the day the company came back to the deduction method. */
  afterMethod: boolean;
}

export interface ContractorsIn22 {
  /** On 1331, and no return deducts it. */
  notDeducted: Units;
  /** Deducted by the returns, and not on 1331. */
  added: AddedVat[];
  /**
   * What both change in the books' balance before a day, had each deduction
   * been booked when the VAT was withheld.
   */
  asDeducted: (day: string) => Units;
  /** Withheld before the returns this can go by, and not on 1331. */
  tooEarly: AddedVat[];
  /** The first day of the returns this goes by. */
  from: string;
  afterMethod: boolean;
  asks: UnnamedVatEntry[];
}

const sum = (all: Units[]) => all.reduce((n, x) => n + x, ZERO);

/** VAT withheld that no entry has put on 1331, and what is left of it. */
export interface Unbooked {
  /** The day it was withheld. */
  date: string;
  amount: Units;
  party: string;
  /** Whether a return deducts it. */
  deducted: boolean;
}

/**
 * What is withheld and not booked, for [22] and for the tax calendar. An entry
 * from `from` on counts first for what a return deducts, and only then for the
 * rest: else VAT that no return may carry would be booked by it, and the later
 * VAT added once more (finance-architect, 2026-12-25). The oldest first. An
 * entry that takes a booking back does the opposite, the other way round.
 */
export function notBooked(
  /** By the entries before a day. */
  moves: WithheldMove[],
  /** The first day of the returns this goes by. */
  from: string
): Unbooked[] {
  return lotsOf(moves, from)
    .filter((x) => x.amount > ZERO)
    .map(({ date, amount, party, deducted }) => ({
      date,
      amount,
      party,
      deducted,
    }));
}

/** Each VAT withheld: what of it is on 1331, and what isn't (`amount`). */
function lotsOf(moves: WithheldMove[], from: string) {
  const lots = moves
    .map(({ what, ...x }, at) => ({
      ...x,
      at,
      withheld: what === 'withheld' || what === 'withBooking',
      amount: what === 'withheld' ? x.amount : ZERO,
      onBooks: ZERO,
    }))
    .filter((x) => x.withheld);
  for (const [at, x] of moves.entries()) {
    // On 1331 by its own entry, and so not before it: an earlier entry can't
    // take that back.
    if (x.what === 'withBooking')
      for (const y of lots.filter((y) => y.at === at)) y.onBooks = x.amount;
    if (x.what !== 'booked' && x.what !== 'takenBack') continue;
    let rest = x.amount;
    const mine = lots.filter((y) => y.party === x.party);
    if (x.what === 'booked') {
      const first = mine.filter((y) => y.deducted && x.date >= from);
      for (const y of [...first, ...mine]) {
        const part = least(y.amount, rest);
        y.amount -= part;
        y.onBooks += part;
        rest -= part;
      }
      continue;
    }
    // Of what was withheld before it. A booking before it can be for later VAT
    // by the rule above: then that is what it takes back.
    const last = mine.filter((y) => y.at < at).reverse();
    const first = last.filter((y) => !y.deducted);
    for (const y of [...first, ...last, ...mine.reverse()]) {
      const part = least(y.onBooks, rest);
      y.onBooks -= part;
      y.amount += part;
      rest -= part;
    }
  }
  return lots;
}

/**
 * What entries of a running period put on 1331 for contractors, less what its
 * return deducts of it: the VAT withheld in it, as far as what is withheld and
 * not on 1331 didn't grow. [22] has what was withheld before, but for what no
 * return deducts and these entries took off again.
 */
export function notByThisPeriod(
  moves: WithheldMove[],
  from: string,
  period: { eve: string; end: string }
): Units {
  const by = (day: string) =>
    lotsOf(
      moves.filter((x) => x.date <= day),
      from
    );
  const [was, now] = [by(period.eve), by(period.end)];
  const onBooks = (all: typeof now) => sum(all.map((x) => x.onBooks));
  const open = (all: typeof now) =>
    sum(all.filter((x) => x.deducted).map((x) => x.amount));
  const back = (deducted: boolean) =>
    sum(takenBackIn(moves, from, period, deducted).map((x) => x.amount));
  const withheld = now.filter((x) => x.deducted && x.date > period.eve);
  return (
    onBooks(now) -
    onBooks(was) -
    sum(withheld.map((x) => x.amount + x.onBooks)) +
    above(open(now) - open(was) - back(true)) +
    back(false)
  );
}

/**
 * VAT withheld that was on 1331 when a period began, and that an entry of the
 * period took off it again. What no return deducts shouldn't have been there
 * by that entry, so it isn't in this period's [22] either.
 */
export function takenBackIn(
  moves: WithheldMove[],
  from: string,
  /** The day before the period, and its last day. */
  { eve, end }: { eve: string; end: string },
  /** Of what a return deducts, or of what none does. */
  deducted: boolean
): Unbooked[] {
  const openBy = (day: string) =>
    notBooked(
      moves.filter((x) => x.date <= day),
      from
    ).filter((x) => x.deducted === deducted && x.date <= eve);
  /** What was open already, and then no more than was taken back. */
  const was = openBy(eve);
  const backs = moves
    .filter((x) => x.what === 'takenBack' && x.date > eve && x.date <= end)
    .map((x) => ({ ...x }));
  const use = (from: { party: string; amount: Units }[], x: Unbooked) => {
    let rest = x.amount;
    for (const y of from) {
      const part = least(y.amount, rest);
      y.amount -= part;
      rest -= part;
    }
    return x.amount - rest;
  };
  return openBy(end)
    .map((x) => {
      const same = was.filter((y) => y.party === x.party && y.date === x.date);
      const more = { ...x, amount: x.amount - use(same, x) };
      const mine = backs.filter((y) => y.party === x.party);
      return { ...more, amount: use(mine, more) };
    })
    .filter((x) => x.amount > ZERO);
}

export function byParty(all: Unbooked[]): AddedVat[] {
  return [...new Set(all.map((x) => x.party))].sort().map((party) => {
    const mine = all.filter((x) => x.party === party);
    return {
      party,
      amount: sum(mine.map((x) => x.amount)),
      months: [...new Set(mine.map((x) => x.date.slice(0, 7)))],
    };
  });
}

/**
 * The contractors' part of [22], on the day before the period. The period's own
 * entries are read too: one can say whose VAT an earlier entry was about.
 */
export async function contractorsIn22(
  fyo: Fyo,
  accounts: { output: string[]; inputs: string[] },
  /** Up to `end`. */
  allBills: BillLeftOut[],
  /** The day before the period, and its last day. */
  { eve, end }: { eve: string; end: string },
  withheldFor: Set<string>,
  { deducts, from, afterMethod }: WithheldDeducted
): Promise<ContractorsIn22> {
  const all = await contractorVatOff1331(
    fyo,
    accounts,
    allBills,
    end,
    withheldFor,
    deducts
  );
  const before = <T extends { date: string }>(xs: T[]) =>
    xs.filter((x) => x.date <= eve);
  const taken = takenBackIn(all.moves, from, { eve, end }, false);
  const dated = [
    ...allBills.map((b) => ({ date: b.date, amount: -b.vat })),
    ...all.taken,
    ...all.ahead.map((x) => ({ date: x.date, amount: -x.amount })),
    ...all.moves.map((x) => ({
      date: x.date,
      amount:
        x.what === 'booked'
          ? -x.amount
          : x.what === 'takenBack' || (x.what === 'withheld' && x.deducted)
          ? x.amount
          : ZERO,
    })),
  ];
  const open = [...notBooked(before(all.moves), from), ...taken];
  return {
    notDeducted:
      sum(before(allBills).map((b) => b.vat)) -
      sum(before(all.taken).map((x) => x.amount)) +
      sum(before(all.ahead).map((x) => x.amount)) +
      sum(taken.map((x) => x.amount)),
    added: byParty(open.filter((x) => x.deducted)),
    asDeducted: (day) =>
      sum(dated.filter((x) => x.date < day).map((x) => x.amount)),
    tooEarly: byParty(open.filter((x) => !x.deducted && x.date < from)),
    from,
    afterMethod,
    asks: before(all.asks),
  };
}

export interface RefundIn22 {
  entries: string[];
  /** Off 1331 in the period, and of it what this return itself asks for. */
  amount: Units;
  own: Units;
  /** Off [22], and what [22] doesn't cover. */
  off: Units;
  beyond: Units;
}

/** What entries of the period take off a [22] of `credit`; null: nothing. */
export async function refundIn22(
  fyo: Fyo,
  accounts: { output: string[]; inputs: string[] },
  contractors: Set<string>,
  bills: BillLeftOut[],
  period: { fromDate: string; toDate: string },
  credit: Units,
  /** [42] of this return. */
  asked: Units,
  /** VAT on imports taken back (issue 403): `off`, of [22]; no refund. */
  imports: { entries: Map<string, Units>; off: Units }
): Promise<RefundIn22 | null> {
  const mine = (await vatRefunds(fyo, accounts, contractors, bills))
    .filter((x) => x.date >= period.fromDate && x.date <= period.toDate)
    .map((x) => ({
      name: x.name,
      amount: x.amount - (imports.entries.get(x.name) ?? ZERO),
    }))
    .filter((x) => x.amount !== ZERO || imports.off > ZERO);
  // Below zero or nothing: a later entry took it back.
  const amount = sum(mine.map((x) => x.amount)) + imports.off;
  if (amount <= ZERO) return null;
  const own = least(amount, above(asked));
  const off = least(amount - own, above(credit));
  return {
    entries: mine.map((x) => x.name),
    amount,
    own,
    off,
    beyond: amount - own - off,
  };
}

/**
 * A refund asked for on a return, [42], is stored nowhere. Until it is booked
 * it is still in the credit that lowers what is to pay: asked about there. The
 * usual refunds need 300 million đồng not deducted yet (VAT Law 48/2024,
 * Article 15.1 to 15.3), so with less there is nothing to ask.
 */
export const REFUND_FROM = parseUnits('300000000')!;

const listed = (all: AddedVat[], money: (v: Units) => string) =>
  all
    .map((x) => `${money(x.amount)} for ${x.party} (${x.months.join(', ')})`)
    .join('; ');

const USE_43 =
  'use [43] of the return for the period just before this one, as first filed (carriedForwardIn)';

/** The notices on [22], each with what it changes. */
export function carriedInIssues(
  c: ContractorsIn22 | null,
  r: RefundIn22 | null,
  asked: Units,
  /** [22] from the books, as shown, on books in VND. */
  shown: Units,
  /** VAT still unpaid (`unpaidIn22`). */
  unpaid: {
    amount: Units;
    /** Issue 435: it is added, and [22] was this without it. */
    was: Units | null;
    /** The owner recorded this return as filed with that. */
    recorded: RecordedBeside | null;
    /** An earlier version showed this period's [22] too low by it. */
    shownLow: { shownLow: string; by: Units } | null;
  },
  money: (v: Units) => string
): Record<string, unknown>[] {
  const issues: Record<string, unknown>[] = [];
  const parts = (all: AddedVat[]) =>
    all.map((x) => ({ ...x, amount: money(x.amount) }));
  if (c?.added.length)
    issues.push({
      code: 'CONTRACTOR_VAT_ADDED_TO_22',
      amount: money(sum(c.added.map((x) => x.amount))),
      contractors: parts(c.added),
      message: `[22] comes from the books, with VAT added that was withheld for foreign contractors and that wasn't on 1331 when this period began: ${listed(
        c.added,
        money
      )}. The returns of those months deduct it. That is right only if they were filed with it in [24]. If a contractor was chosen for the VAT return only after a return was filed, its [43] doesn't have it: ask the owner, and ${USE_43}.`,
    });
  if (c?.tooEarly.length)
    issues.push({
      code: 'CONTRACTOR_VAT_NOT_IN_22',
      from: c.from,
      ...(c.afterMethod ? { afterMethod: true } : {}),
      amount: money(sum(c.tooEarly.map((x) => x.amount))),
      contractors: parts(c.tooEarly),
      message: `VAT withheld for foreign contractors before ${c.from}${
        c.afterMethod ? ', when the company changed its VAT method,' : ''
      } wasn't on 1331 by that day, or was taken off it again, and [22] from the books is without it: ${listed(
        c.tooEarly,
        money
      )}. ${
        c.afterMethod
          ? "VAT that wasn't deducted before that change belongs in cost, not in [22] (Decree 181/2025, Article 23.11): ask the accountant."
          : `If a return deducted it, [22] is too low by it: ${USE_43}. If that return only carried it forward in [43], ask the accountant whether it needs correcting.`
      }`,
    });
  if (r) {
    const [amount, own, off, beyond] = [r.amount, r.own, r.off, r.beyond].map(
      money
    );
    const words = [
      `${namedDocuments(
        r.entries
      )} took ${amount} of input VAT off 1331 in this period, into money, a receivable or another tax, such as a refund.`,
      ...(r.own > ZERO
        ? [
            `${own} of it counts as the refund that this return asks for ([42]), so [22] stays as it is for that. An older refund of the same amount can't be told apart: if it was one, ${USE_43}.`,
          ]
        : []),
      ...(r.off > ZERO
        ? [
            `${off} is taken off [22], as a refund booked now was asked for on an earlier return, whose [43] is without it.${
              asked > ZERO
                ? ''
                : ' If this return itself asks for that refund, give it as [42] (refundRequested); [22] then stays.'
            }`,
          ]
        : []),
      ...(r.beyond > ZERO
        ? [
            `${beyond} is more than [22]. It was still in the credit of an earlier return, which may need a correction: ask the accountant. The form has no line for it here.`,
          ]
        : []),
    ];
    issues.push({
      code: 'VAT_OFF_1331_IN_PERIOD',
      entries: r.entries,
      amount,
      ownRefund: own,
      takenOff22: off,
      beyond22: beyond,
      ...(r.off > ZERO && asked === ZERO ? { asks42: true } : {}),
      message: words.join(' '),
    });
  }
  if (unpaid.was !== null)
    issues.push({
      code: 'UNPAID_VAT_NOT_IN_22',
      amount: money(unpaid.amount),
      before: money(unpaid.was),
      now: money(shown),
      reasons: [{ why: 'unpaidOwn', amount: money(unpaid.amount) }],
      ...(unpaid.recorded ? { recorded: unpaid.recorded } : {}),
      message: `[22] is ${money(
        shown
      )}. VAT of an earlier period was still unpaid when this one began, by the books, and it doesn't lower the credit carried forward. Pacioli ${VAT_UNPAID_BEFORE} and earlier took it off and showed ${money(
        unpaid.was
      )}. ${
        unpaid.recorded
          ? `${recordedWords(
              unpaid.recorded
            )} The owner shows it to the accountant, who decides on a supplementary return. If one has been filed since, record that too.`
          : 'If a return was filed with such a lower [22], the owner shows it to the accountant, who decides on a supplementary return.'
      } What it changes in the credit normally goes into [38] of the return for the period in which it is found, and only there: [22] isn't raised as well. The unpaid VAT itself is still to pay, with interest once it is overdue. If it was paid before this period began, the payment isn't in the books: ask the owner.`,
    });
  else if (unpaid.amount > ZERO) {
    const { shownLow } = unpaid;
    issues.push({
      code: 'UNPAID_VAT_IN_22',
      amount: money(unpaid.amount),
      ...(shownLow
        ? {
            period: shownLow.shownLow,
            by: money(shownLow.by),
            now: money(shown + unpaid.amount),
          }
        : {}),
      message: `[22] from the books can be too low by up to ${money(
        unpaid.amount
      )}: VAT of an earlier period was still unpaid when this one began, and 33311 holds it, though a later period ended in credit. Unpaid VAT doesn't lower the credit carried forward. If that return is filed, ${USE_43}. The unpaid VAT itself is still to pay.${
        shownLow
          ? ` It isn't added, as Pacioli ${VAT_UNPAID_BEFORE} and earlier showed [22] of ${
              shownLow.shownLow
            } too low by ${money(
              shownLow.by
            )}, and whether that return was filed so isn't known. The owner records the return for the period just before this one, as filed: its [43] is then [22] here. That is ${money(
              shown + unpaid.amount
            )} only if ${
              shownLow.shownLow
            } was filed with the right figure. If ${
              shownLow.shownLow
            } was filed with the lower figure, the accountant decides on a supplementary return.`
          : ''
      }`,
    });
  }
  if (shown >= REFUND_FROM)
    issues.push({
      code: 'VAT_REFUND_NOT_BOOKED',
      amount: money(shown),
      message: `[22] from the books is ${money(
        shown
      )}, and from 300 million đồng a VAT refund can be asked for. If the company asked for one on an earlier return ([42]) and it isn't booked on 1331 by the end of this period, it is still in this figure: ask the owner, and ${USE_43}.`,
    });
  return issues;
}
