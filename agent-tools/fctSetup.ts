/**
 * Issue 298, second head: which foreign contractors were in use on the VAT
 * return, and on what terms, on a day: the list the owner saved, and each
 * party's mark and terms, as one value. Without a day it is today's, read in
 * the same way, so two of them differ in the day alone.
 *
 * - The list: `FctReturnChoice` keeps every save with its time.
 * - A party's terms: every change leaves an `AuditRecord` (PartyFctChanged)
 *   with the whole terms before it, by the agent's tool and by the owner's
 *   page. On day D they are the `before` of the first change after D; with
 *   none after it, as they are now.
 *
 * - Goods priced separately (issue 382): every answer is kept with its time.
 *
 * A day lasts to its end in the company's time zone. Changes made outside
 * Pacioli aren't seen.
 */
import type { Fyo } from 'fyo';
import {
  companyTimeZone,
  companyTodaySync,
  dateIn,
} from 'models/companyTimeZone';
import {
  fctDefaultsOf,
  FctPartyDefaults,
  FCT_PARTY_FIELDS,
  hasFctFields,
} from 'models/regionalModels/vn/fctParty';
import {
  GoodsApart,
  savedContractorNames,
  savedFctChoices,
  SavedFctChoice,
  savedGoodsApart,
} from 'models/regionalModels/vn/fctReturnChoices';
import { filingPeriods, savedFiling } from 'models/taxFilingChoices';
import { ModelNameEnum } from 'models/types';
import { calendarDateString } from 'models/posting/postingContent';
import { returnDeadline } from './returnDeadline';
import { vatPeriod } from './tools/taxPeriod';

type Row = Record<string, unknown>;
export type FctTerms = Map<string, FctPartyDefaults>;

export interface FctSetup {
  /** The owner's list in force for the year; null: never saved. */
  saved: SavedFctChoice | null;
  /** Every party's, also of those who are no contractors. */
  terms: FctTerms;
  /** Whose goods and services are priced separately (issue 382). */
  goods: GoodsApart[];
}

/** A record's `before`, read as a party's own fields are. */
function termsBefore(record: unknown): FctPartyDefaults | null {
  let b: Partial<FctPartyDefaults> | null;
  try {
    b = JSON.parse(String(record)) as Partial<FctPartyDefaults> | null;
  } catch {
    return null;
  }
  if (!b || typeof b !== 'object') return null;
  const price = b.priceIncludesTax;
  return fctDefaultsOf({
    foreignContractor: b.foreignContractor,
    fctVatGroup: b.vatGroup,
    fctCitLine: b.citLine,
    fctSecuritiesKind: b.securitiesKind,
    fctPriceIncludesTax:
      price === true ? 'includes' : price === false ? 'excludes' : null,
    fctTreatyCitReliefPercent: b.treatyCitReliefPercent,
    fctBorneTaxAccount: b.borneTaxAccount,
  });
}

/**
 * The contractors in use by a setup: the saved ones who are still parties and,
 * with one of them, every marked party. None saved: no mark counts.
 */
export function contractorsBy({ saved, terms }: FctSetup): Set<string> {
  const listed = new Set((saved?.value ?? []).filter((p) => terms.has(p)));
  if (listed.size)
    for (const [party, d] of terms) if (d.foreignContractor) listed.add(party);
  return listed;
}

/** The terms a VAT return is worked out by. */
const COUNTED = [
  'foreignContractor',
  'vatGroup',
  'citLine',
  'securitiesKind',
  'priceIncludesTax',
  'treatyCitReliefPercent',
] as const;

/** What the owner's answers on goods come to for a party, in one value. */
const goodsTerm = (answers: GoodsApart[], party: string) => {
  const its = answers.filter((a) => a.party === party);
  const all = its.some((a) => a.apart && !a.bill);
  // A "no" says something only beside a "yes" for all the bills.
  return JSON.stringify(
    its
      .filter((a) => a.apart || (a.bill && all))
      .map((a) => [a.bill ?? '', a.apart, ...[...a.goods].sort()])
      .sort((a, b) => (String(a[0]) < String(b[0]) ? -1 : 1))
  );
};

export interface FctSetupChange {
  added: string[];
  takenOff: string[];
  otherTerms: string[];
}

/** What happened to whom between two setups; null: nothing. */
export function setupChange(
  then: FctSetup,
  now: FctSetup
): FctSetupChange | null {
  const [was, is] = [contractorsBy(then), contractorsBy(now)];
  const sorted = (names: Iterable<string>, keep: (p: string) => boolean) =>
    [...names].filter(keep).sort((a, b) => a.localeCompare(b));
  const change = {
    added: sorted(is, (p) => !was.has(p)),
    takenOff: sorted(was, (p) => !is.has(p)),
    otherTerms: sorted(
      is,
      (p) =>
        was.has(p) &&
        (COUNTED.some(
          (k) => then.terms.get(p)?.[k] !== now.terms.get(p)?.[k]
        ) ||
          goodsTerm(then.goods, p) !== goodsTerm(now.goods, p))
    ),
  };
  return Object.values(change).some((names) => names.length) ? change : null;
}

/** One request's reader of setups: each table is read once. */
export function fctSetups(fyo: Fyo) {
  let parties: Promise<FctTerms> | null = null;
  let changes: Promise<
    { party: string; on: string; before: unknown }[]
  > | null = null;
  let posted: Promise<string | null> | null = null;
  const zone = async () => (await companyTimeZone(fyo)).timeZone;

  const termsNow = () =>
    (parties ??= (async () =>
      new Map(
        (
          (await fyo.db.getAllRaw(ModelNameEnum.Party, {
            fields: ['name', ...(hasFctFields(fyo) ? FCT_PARTY_FIELDS : [])],
          })) as Row[]
        ).map((r) => [String(r.name), fctDefaultsOf(r)])
      ))());
  /** Every change, the first one first, with its day. */
  const recorded = () =>
    (changes ??= (async () => {
      const timeZone = await zone();
      return (
        (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
          fields: ['name', 'targetName', 'before', 'created'],
          filters: { kind: 'PartyFctChanged' },
        })) as Row[]
      )
        .map((r) => ({ ...r, at: new Date(r.created as string).getTime() }))
        .filter((r) => !Number.isNaN(r.at))
        .sort(
          (a, b) =>
            a.at - b.at ||
            (String((a as Row).name) < String((b as Row).name) ? -1 : 1)
        )
        .map((r: Row) => ({
          party: String(r.targetName),
          on: dateIn(new Date(r.at as number), timeZone),
          before: r.before,
        }));
    })());
  /** The day the first entry was posted, by the clock; null: none yet. */
  const firstPosted = () =>
    (posted ??= (async () => {
      const [first] = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['created'],
        orderBy: 'created',
        order: 'asc',
        limit: 1,
      })) as { created?: string }[];
      return first?.created
        ? dateIn(new Date(first.created), await zone())
        : null;
    })());

  /** The setup for a year's returns at the end of `day`; today's without. */
  async function at(year: string, day?: string): Promise<FctSetup> {
    const saved = (await savedFctChoices(fyo, year, day)).fctContractors;
    const now = await termsNow();
    const goods = await savedGoodsApart(fyo, day);
    if (!day) return { saved, terms: now, goods };
    const terms = new Map(now);
    const known = new Set<string>();
    for (const c of await recorded()) {
      if (c.on <= day || known.has(c.party) || !terms.has(c.party)) continue;
      known.add(c.party);
      const before = termsBefore(c.before);
      // One that can't be read: as now, so nothing is said of that party. The
      // next change's `before` is of a later day.
      if (before) terms.set(c.party, before);
    }
    return { saved, terms, goods };
  }

  /**
   * Whoever was a contractor at any time: on a list the owner saved, marked
   * now, or marked before a change. For figures about the past, which a mark
   * taken off later must not change (issue 390).
   */
  async function ever(): Promise<Set<string>> {
    const marked = (terms: FctPartyDefaults | null | undefined) =>
      Boolean(terms?.foreignContractor);
    return new Set([
      ...(await savedContractorNames(fyo)),
      ...[...(await termsNow())].filter(([, d]) => marked(d)).map(([p]) => p),
      ...(await recorded())
        .filter((c) => marked(termsBefore(c.before)))
        .map((c) => c.party),
    ]);
  }

  /**
   * The setup a period's return was due with: at the end of its last day to
   * file. Null when there is nothing to compare with: that day hasn't passed,
   * Pacioli doesn't know it, or these books had no entry yet.
   */
  async function whenDue(
    kind: 'month' | 'quarter',
    period: { fromDate: string; toDate: string }
  ): Promise<{ day: string; setup: FctSetup } | null> {
    const day = (await returnDeadline(fyo, kind, period.toDate))?.dueOn;
    if (!day || companyTodaySync(fyo) <= day) return null;
    const first = await firstPosted();
    if (!first || first > day) return null;
    return { day, setup: await at(period.fromDate.slice(0, 4), day) };
  }

  /**
   * Of these bills, those whose VAT the return of their own period deducted,
   * as their contractor wasn't in use when it was due, with that period. A
   * return has a bill by its day in the books, also one counted late. The
   * period is by the saved filing frequency, else by `kind`.
   */
  async function deductedThen(
    bills: { bill: string; party: string }[],
    kind: 'month' | 'quarter'
  ): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    if (!bills.length) return out;
    const days = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
      fields: ['name', 'date'],
      filters: { name: ['in', [...new Set(bills.map((b) => b.bill))]] },
    })) as { name: string; date: string | Date }[];
    const { stretches } = await savedFiling(fyo);
    const periods = new Map<string, string>();
    for (const { name, date } of days) {
      const month = calendarDateString(date)?.slice(0, 7);
      if (!month) continue;
      const saved = filingPeriods(stretches, month, month)[0]?.months;
      const quarterly = saved ? saved === 3 : kind === 'quarter';
      periods.set(
        name,
        quarterly
          ? `${month.slice(0, 4)}-Q${Math.ceil(Number(month.slice(5)) / 3)}`
          : month
      );
    }
    const due = new Map<string, Awaited<ReturnType<typeof whenDue>>>();
    for (const key of new Set(periods.values())) {
      const p = vatPeriod(key);
      due.set(key, await whenDue(p.kind, p));
    }
    for (const { bill, party } of bills) {
      const key = periods.get(bill);
      const then = key && due.get(key);
      if (!key || !then) continue;
      const { setup } = then;
      const leftOut =
        contractorsBy(setup).has(party) &&
        setup.terms.get(party)?.vatGroup !== 'notSubject';
      if (!leftOut) out.set(bill, key);
    }
    return out;
  }

  return { at, ever, whenDue, deductedThen };
}
export type FctSetups = ReturnType<typeof fctSetups>;
