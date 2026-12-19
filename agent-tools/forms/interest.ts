/**
 * Task vn10 (issue 205; #108, #110): loan interest on its own line on
 * Vietnam's B02 and B03, and in their notes. Both charts keep it inside 635,
 * so only the owner can say which accounts hold it: the list saved on the CIT
 * page for the interest cap (`interestAccounts`, models/regionalModels/vn/
 * citReturnChoices.ts), read here and never guessed from a name. With no
 * list, a form is as it was: the line is empty, with its reason.
 *
 * Pacioli's own exchange differences on those accounts (the generated line of
 * a foreign-currency entry, a revaluation's lines) aren't interest, as the
 * cap has it (task fx111).
 */
import type { Fyo } from 'fyo';
import { savedCitReturnChoices } from 'models/regionalModels/vn/citReturnChoices';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { INTEREST_TICK, INTEREST_TICK_VND } from 'regional/forms/types';
import type {
  CashFlowTerm,
  FormDefinition,
  FormLine,
} from 'regional/forms/types';
import { storedCalendarDate } from 'utils/dates';

/** The cash flow's own lines for it, which cashLines makes. */
export const INTEREST_ADDED = 'interestExpense';
export const INTEREST_PAID = 'interestPaid';

/** The codes the owner ticked; a code takes its sub-accounts. */
export interface InterestCodes {
  /** Under 635: loan interest. */
  expense: string[];
  /** Under 515: interest received, which is no gain on what is sold. */
  income: string[];
}
export const NO_INTEREST: InterestCodes = { expense: [], income: [] };

/** A condensed form shows none of these lines: its totals don't move. */
export const hasInterestLines = (def: FormDefinition): boolean =>
  def.lines.some(
    (l) => l.interest && (!def.shownLines || def.shownLines.includes(l.code))
  );

export async function interestCodes(
  fyo: Fyo,
  def: FormDefinition
): Promise<InterestCodes> {
  const lines = hasInterestLines(def);
  if (!lines && !def.cashLines) return NO_INTEREST;
  // The lists are the company's, not a year's: any year reads them.
  const saved = await savedCitReturnChoices(fyo, '');
  return {
    expense: (lines && saved.interestAccounts?.value) || [],
    income: saved.interestIncomeAccounts?.value ?? [],
  };
}

/**
 * Issue 205 (verifier S4): a form presented in VND from books in another
 * currency reads no ticked account, so its empty interest lines don't offer
 * one.
 */
export function withoutTick(def: FormDefinition): FormDefinition {
  const lines = def.lines.map((l): FormLine => {
    const s = l.source;
    if (s.kind !== 'none' || !s.reason.includes(INTEREST_TICK)) return l;
    return {
      ...l,
      source: {
        ...s,
        reason: s.reason.replace(INTEREST_TICK, INTEREST_TICK_VND),
      },
    };
  });
  return { ...def, lines };
}

/** The form with its interest lines read from the accounts ticked. */
export function withInterest(
  def: FormDefinition,
  codes: string[]
): FormDefinition {
  if (!codes.length) return def;
  const cash = (from: CashFlowTerm['from'], line: string) => ({
    kind: 'cashFlow' as const,
    terms: [{ from, lines: [line] }],
  });
  const lines = def.lines.map((l): FormLine => {
    if (l.interest === 'paid')
      return { ...l, source: cash('workingCapital', INTEREST_PAID) };
    if (l.interest && def.cashLines)
      return { ...l, source: cash('adjustments', INTEREST_ADDED) };
    if (l.interest) {
      // A figure of the books now: nothing for the accountant to fill in.
      const { fill: _, ...own } = l;
      return {
        ...own,
        source: {
          kind: 'accounts',
          terms: [{ prefixes: codes, measure: 'movement', side: 'net' }],
        },
      };
    }
    if (l.source.kind !== 'cashFlow') return l;
    // No other line takes them.
    const terms = l.source.terms.map((t) => {
      const not =
        t.from === 'adjustments'
          ? INTEREST_ADDED
          : t.from === 'workingCapital'
          ? INTEREST_PAID
          : null;
      return not && !t.lines
        ? { ...t, excludeLines: [...(t.excludeLines ?? []), not] }
        : t;
    });
    return { ...l, source: { ...l.source, terms } };
  });
  return { ...def, lines };
}

/**
 * Pacioli's own exchange differences in [from, to], debit − credit, per
 * journal entry and account. Posted entries only.
 */
export async function ownDifferences(
  fyo: Fyo,
  accounts: Set<string>,
  from: string,
  to: string
): Promise<Map<string, Map<string, Money>>> {
  const out = new Map<string, Map<string, Money>>();
  if (!accounts.size) return out;
  const entries = new Map<string, boolean>();
  for (const e of await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name', 'date', 'revaluationBasis'],
    filters: { submitted: true, cancelled: false },
  })) {
    const date = storedCalendarDate(e.date as string) ?? '';
    if (date >= from && date <= to)
      entries.set(String(e.name), !!e.revaluationBasis);
  }
  for (const l of await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: ['parent', 'account', 'debit', 'credit', 'isExchangeDifference'],
    filters: { account: ['in', [...accounts]] },
  })) {
    const entry = String(l.parent);
    const revalued = entries.get(entry);
    if (revalued === undefined) continue;
    if (!revalued && !l.isExchangeDifference) continue;
    const own = out.get(entry) ?? new Map<string, Money>();
    const account = String(l.account);
    own.set(
      account,
      (own.get(account) ?? fyo.pesa(0))
        .add(fyo.pesa(String(l.debit ?? 0)))
        .sub(fyo.pesa(String(l.credit ?? 0)))
    );
    out.set(entry, own);
  }
  return out;
}

/**
 * What an account (and party) owes, and how much of it is interest: at least
 * `least`, at most `most`. The two part when a payment could have been for
 * either; from then on only an empty account is certain again.
 */
export class InterestOwed {
  private readonly on = new Map<
    string,
    { balance: Money; least: Money; most: Money }
  >();
  constructor(private readonly zero: Money) {}

  private of(key: string) {
    let o = this.on.get(key);
    if (!o) {
      o = { balance: this.zero, least: this.zero, most: this.zero };
      this.on.set(key, o);
    }
    return o;
  }

  /** Owed, with `interest` of it certain, or null when the books don't say. */
  owe(key: string, amount: Money, interest: Money | null): void {
    const o = this.of(key);
    o.balance = o.balance.add(amount);
    o.least = o.least.add(interest ?? this.zero);
    o.most = o.most.add(interest ?? amount);
  }

  /**
   * Issue 205 (verifier S4): interest owed taken back (Dr 335 / Cr 6351): it
   * was interest, so no later payment of what is left can be that interest.
   */
  takeBack(key: string, amount: Money): void {
    const o = this.of(key);
    const less = (v: Money) => (v.gt(amount) ? v.sub(amount) : this.zero);
    o.balance = o.balance.sub(amount);
    const left = o.balance.isPositive() ? o.balance : this.zero;
    o.most = less(o.most).lte(left) ? less(o.most) : left;
    o.least = less(o.least).lte(o.most) ? less(o.least) : o.most;
  }

  /** The interest in paying `amount`; null when it could be either. */
  pay(key: string, amount: Money): Money | null {
    const o = this.of(key);
    const min = (a: Money, b: Money) => (a.lte(b) ? a : b);
    const known = o.least.eq(o.most);
    const all = amount.gte(o.balance);
    const none = !o.most.isPositive();
    const interest = none
      ? this.zero
      : known && (all || o.most.gte(o.balance))
      ? min(amount, o.most)
      : null;
    o.balance = o.balance.sub(amount);
    const left = o.balance.isPositive() ? o.balance : this.zero;
    const less = (v: Money, by: Money) => (v.gt(by) ? v.sub(by) : this.zero);
    o.least = less(o.least, interest ?? amount);
    o.most = min(less(o.most, interest ?? this.zero), left);
    if (o.least.gt(o.most)) o.least = o.most;
    return interest;
  }
}
