/**
 * [22] of the VAT return from the books. It is the last return's [43], and the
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
} from './contractorVatOff1331';
import { parseUnits, Units, ZERO } from './decimal';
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
  /** Withheld before the returns this can go by, and not on 1331. */
  tooEarly: AddedVat[];
  /** The first day of the returns this goes by. */
  from: string;
  afterMethod: boolean;
  asks: UnnamedVatEntry[];
}

const sum = (all: Units[]) => all.reduce((n, x) => n + x, ZERO);

interface Move {
  date: string;
  amount: Units;
  party: string;
}
/** VAT withheld that no entry has put on 1331, and what is left of it. */
export interface Unbooked extends Move {
  /** Whether a return deducts it. */
  deducted: boolean;
}

/**
 * What is withheld and not booked, for [22] and for the tax calendar. An entry
 * from `from` on counts first for what a return deducts, and only then for the
 * rest: else VAT that no return may carry would be booked by it, and the later
 * VAT added once more (finance-architect, 2026-12-25). The oldest first.
 */
export function notBooked(
  { unbooked, notDeducted }: { unbooked: Move[]; notDeducted: Move[] },
  /** The first day of the returns this goes by. */
  from: string
): Unbooked[] {
  const byDate = (a: Move, b: Move) => a.date.localeCompare(b.date);
  const moves = [
    ...unbooked.map((x) => ({ ...x, deducted: true })),
    ...notDeducted.map((x) => ({ ...x, deducted: false })),
  ].sort(byDate);
  const open = moves.filter((x) => x.amount > ZERO);
  for (const x of moves.filter((m) => m.amount < ZERO)) {
    let rest = -x.amount;
    const mine = open.filter((y) => y.party === x.party);
    const first = mine.filter((y) => y.deducted && x.date >= from);
    for (const y of [...first, ...mine]) {
      const part = least(y.amount, rest);
      y.amount -= part;
      rest -= part;
    }
  }
  return open.filter((x) => x.amount > ZERO);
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

/** The contractors' part of [22], on the day before the period. */
export async function contractorsIn22(
  fyo: Fyo,
  accounts: { output: string; inputs: string[] },
  bills: BillLeftOut[],
  /** The day before the period. */
  day: string,
  withheldFor: Set<string>,
  { deducts, from, afterMethod }: WithheldDeducted
): Promise<ContractorsIn22> {
  const { taken, asks, ahead, unbooked, notDeducted } =
    await contractorVatOff1331(fyo, accounts, bills, day, withheldFor, deducts);
  const open = notBooked({ unbooked, notDeducted }, from);
  return {
    notDeducted:
      sum(bills.map((b) => b.vat)) -
      sum(taken.map((x) => x.amount)) +
      sum(ahead.map((x) => x.amount)),
    added: byParty(open.filter((x) => x.deducted)),
    tooEarly: byParty(open.filter((x) => !x.deducted && x.date < from)),
    from,
    afterMethod,
    asks,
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
  accounts: { output: string; inputs: string[] },
  contractors: Set<string>,
  bills: BillLeftOut[],
  period: { fromDate: string; toDate: string },
  credit: Units,
  /** [42] of this return. */
  asked: Units
): Promise<RefundIn22 | null> {
  const mine = (await vatRefunds(fyo, accounts, contractors, bills)).filter(
    (x) => x.date >= period.fromDate && x.date <= period.toDate
  );
  // Below zero or nothing: a later entry took it back.
  const amount = sum(mine.map((x) => x.amount));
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

const USE_43 = 'use its [43] instead (carriedForwardIn)';

/** The notices on [22], each with what it changes. */
export function carriedInIssues(
  c: ContractorsIn22 | null,
  r: RefundIn22 | null,
  asked: Units,
  /** [22] from the books, as shown, on books in VND. */
  shown: Units,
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
      } wasn't on 1331 by that day, and [22] from the books is without it: ${listed(
        c.tooEarly,
        money
      )}. ${
        c.afterMethod
          ? "VAT that wasn't deducted before that change belongs in cost, not in [22] (Decree 181/2025, Article 23.11): ask the accountant."
          : `If a return deducted it, [22] is too low by it: ${USE_43}.`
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
            `${own} of it counts as the refund that this return asks for ([42]), so [22] stays as it is for that. An older refund of the same amount can't be told apart: if it was one, use [43] of the last return filed.`,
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
