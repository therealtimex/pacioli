/**
 * The figures of declared imports (Vietnam, issue 403), for the VAT return,
 * the purchase list, the tax calendar and month end: they all ask here, so
 * that a slip is on one return for all of them.
 *
 * In the books the VAT stands on 133 from its entry's day on, on a return only
 * by its slip. Where the two differ, `carried` says by how much [22] from the
 * books is wrong, and `onBooks` what the comparison with 133 has to leave out.
 */
import type { Fyo } from 'fyo';
import { filingPeriodStart } from '../contractorTax';
import { above, least } from '../contractorTaxPaid';
import {
  formatUnits,
  parseUnits,
  roundHalfAwayFromZero,
  Units,
  ZERO,
} from '../decimal';
import { vatPeriod } from '../tools/taxPeriod';
import { companyCurrency } from 'models/baseModels/JournalEntry/foreignCurrency';
import { companyTodaySync } from 'models/companyTimeZone';
import { savedFiling } from 'models/taxFilingChoices';
import { ModelNameEnum } from 'models/types';
import { addDays } from '../money';
import { returnDeadline } from '../returnDeadline';
import { importsMoved } from './filedLater';
import {
  filedDifference,
  filedLine,
  FiledReturn,
  lineOr0,
  SlipAnswer,
  slipsKnown,
} from './filedReturns';
import {
  entryVatOf,
  importVatAccounts,
  importVatIn,
  importVatOf,
} from './importVat';
import {
  bookedOf,
  customsRecords,
  Declaration,
  EntryVat,
  FiledImports,
  Placed,
  placeSlips,
  Slip,
} from './customsRecords';

/** A slip with its place, and the part of the goods' value that goes with it. */
export interface PlacedSlip extends Slip, Placed {
  declaration: Declaration;
  /** The filing period of its day. */
  period: string;
  /** What of it is on no filed return, where one left it out. */
  rest: Units;
  /** Of the taxable value: the customs value with all taxes but VAT. */
  value: Units;
}

export interface Customs {
  /** Those that stand, by day. */
  declarations: Declaration[];
  /** Not counted, as nobody approved the papers as they are: the numbers. */
  unapproved: string[];
  /** Counted, but approved with a key replaced since: the numbers. */
  unchecked: string[];
  /** Approved, and no entry that stands has their VAT on 133. */
  waitForEntry: Declaration[];
  /** Booked, and not paid in full: this much of the VAT has no slip. */
  waitForSlip: { declaration: Declaration; unpaid: Units }[];
  slips: PlacedSlip[];
  /** What the return of these days has: for [24a], and for [23a]. */
  on(from: string, to: string): Declared;
  /**
   * Of the VAT on imports that a filed return has, what is of declared ones:
   * the rest belongs to entries without a declaration.
   */
  inFiled(period: string): Units;
  /** The part of `inFiled` that is of slips not on their own return. */
  later(period: string): Units;
  /**
   * What [22] from the books has to go up by, on a day; below zero, down.
   * `upTo`: only with the slips up to a day.
   */
  carried(from: string, upTo?: string): Units;
  /** What entries put on 133 in a span of days for them, by entry. */
  onBooks(from: string, to: string): Map<string, Units>;
}

/** On one return: the slips' VAT, and the value of its goods. */
export interface Declared {
  vat: Units;
  value: Units;
  slips: PlacedSlip[];
  /** Without VAT at import, so without a slip. */
  free: { declaration: Declaration; value: Units }[];
}

/** The value that import VAT is charged on: with all taxes but VAT. */
const taxableOf = (d: Declaration) =>
  d.goods.reduce(
    (n, g) => n + g.value + (g.duty ?? ZERO) + (g.otherTaxes ?? ZERO),
    ZERO
  );

/**
 * Pure. The value over the slips, by their VAT; without a rest, so that a
 * declaration that is paid in full has all of it.
 */
export function valueOf(d: Declaration): Map<string, Units> {
  const all = taxableOf(d);
  const parts = new Map<string, Units>();
  let vat = ZERO;
  let had = ZERO;
  for (const s of d.slips) {
    vat += s.vat;
    const upTo =
      d.vat === ZERO ? ZERO : roundHalfAwayFromZero((all * vat) / d.vat);
    parts.set(s.name, upTo - had);
    had = upTo;
  }
  return parts;
}
const startOf = (period: string) => vatPeriod(period).fromDate;

export interface CustomsAsked {
  /** The filing period of a day. */
  periodOf: (day: string) => string;
  filed: FiledImports[];
  overdue: (period: string) => boolean;
  unapproved?: string[];
  unchecked?: string[];
}

/** Pure: the figures from the papers and their entries. */
export function customsFigures(
  declarations: Declaration[],
  entries: Map<string, EntryVat>,
  { periodOf, filed, overdue, unapproved = [], unchecked = [] }: CustomsAsked
): Customs {
  const booked = bookedOf(declarations, entries);
  const those = declarations.filter((d) => booked.has(d.name));
  const plain = those.flatMap((declaration) => {
    const value = valueOf(declaration);
    return declaration.slips.map((s) => ({
      ...s,
      declaration,
      period: periodOf(s.day),
      value: value.get(s.name) ?? ZERO,
    }));
  });
  const places = placeSlips(plain, filed, overdue);
  const sum = (of: Units[]) => of.reduce((a, b) => a + b, ZERO);
  const slips = plain.map((s): PlacedSlip => {
    const placed = places.get(s.name) as Placed;
    return { ...s, ...placed, rest: s.vat - sum(placed.had.map((h) => h.vat)) };
  });
  const dayOf = (d: Declaration) => entries.get(d.entry ?? '')?.date ?? '';
  const onBooks = (from: string, to: string) => {
    const by = new Map<string, Units>();
    for (const d of those)
      if (d.entry && dayOf(d) >= from && dayOf(d) <= to)
        by.set(d.entry, (by.get(d.entry) ?? ZERO) + d.vat);
    return by;
  };
  const hadIn = (period: string) =>
    slips.flatMap((s) => s.had).filter((h) => h.in === period && !h.by22);
  const later = (period: string) => sum(hadIn(period).map((h) => h.vat));
  return {
    declarations,
    unapproved,
    unchecked,
    waitForEntry: declarations.filter((d) => !booked.has(d.name)),
    waitForSlip: those
      .map((declaration) => ({
        declaration,
        unpaid: declaration.vat - sum(declaration.slips.map((s) => s.vat)),
      }))
      .filter((x) => x.unpaid > ZERO),
    slips,
    on(from, to) {
      const here = (day: string) => day >= from && day <= to;
      const its = slips.filter(
        (s) => 'on' in s.place && here(startOf(s.place.on))
      );
      // Without VAT at import there is no slip: by the declaration's day.
      const free = those
        .filter((d) => d.vat === ZERO && here(d.date))
        .map((declaration) => ({ declaration, value: taxableOf(declaration) }));
      return {
        vat: sum(its.map((s) => s.vat)),
        value: sum([...its.map((s) => s.value), ...free.map((d) => d.value)]),
        slips: its,
        free,
      };
    },
    inFiled(period) {
      const f = filed.find((x) => x.period === period);
      if (!f) return ZERO;
      const those = (which: (p: Placed['place']) => boolean) =>
        sum(slips.filter((s) => which(s.place)).map((s) => s.vat));
      const on = those((p) => 'on' in p && p.on === period);
      // Not told apart yet: IMPORT_VAT_WHICH_RETURN asks about these.
      const asked = those((p) => 'asks' in p && p.asks === period && !p.in22);
      const said = sum(
        hadIn(period)
          .filter((h) => h.said)
          .map((h) => h.vat)
      );
      return (
        on +
        least(above((f.claimed ?? ZERO) - f.others - on - said), asked) +
        later(period)
      );
    },
    later,
    carried: (from, upTo = from) =>
      sum(
        slips
          .filter((s) => s.day <= upTo)
          .flatMap((s) =>
            'on' in s.place
              ? [{ in: s.place.on, vat: s.vat, by22: undefined }]
              : s.had
          )
          // What a [22] had is in it already on that return itself.
          .filter((h) =>
            h.by22 ? startOf(h.in) <= from : startOf(h.in) < from
          )
          .map((h) => h.vat)
      ) - sum(those.filter((d) => dayOf(d) < from).map((d) => d.vat)),
    onBooks,
  };
}

/**
 * What a purchase list has in its net for goods that a declaration has: that
 * counts by the declaration's value, on the return of its slip. By the share
 * of the bill's lines, as the list has a bill's net after its discounts and in
 * đồng.
 */
export async function billedOf(
  fyo: Fyo,
  customs: Customs,
  purchases: { rows: { invoice: string; net: string }[] }
): Promise<Units> {
  const waits = new Set(customs.waitForEntry.map((d) => d.name));
  const shares = new Map<string, Units>();
  for (const d of customs.declarations)
    if (!waits.has(d.name))
      for (const g of d.goods)
        if (g.bill)
          shares.set(g.bill, (shares.get(g.bill) ?? ZERO) + g.billShare);
  let all = ZERO;
  for (const [bill, share] of shares) {
    const net = purchases.rows
      .filter((r) => r.invoice === bill)
      .reduce((n, r) => n + (parseUnits(r.net) ?? ZERO), ZERO);
    if (net === ZERO) continue;
    const lines = (
      (await fyo.db.getAllRaw('PurchaseInvoiceItem', {
        fields: ['amount'],
        filters: { parent: bill },
      })) as { amount: unknown }[]
    ).reduce((n, l) => n + (parseUnits(l.amount ?? 0) ?? ZERO), ZERO);
    if (lines > ZERO)
      all += roundHalfAwayFromZero((net * least(share, lines)) / lines);
  }
  return all;
}

/** As it stands today, for who has neither the periods nor the records yet. */
export const customsToday = async (
  fyo: Fyo,
  filed: FiledReturn[],
  again?: FiledReturn | null
): Promise<Customs | null> =>
  customsOf(fyo, {
    periodStart: filingPeriodStart((await savedFiling(fyo)).stretches, 'month'),
    filed,
    again,
    today: companyTodaySync(fyo),
  });

/**
 * By filed return: the slips whose VAT was in the books that its [22] is from.
 * `booksAt` is the number of the last ledger row then, not a day: the rows are
 * numbered in the order they were written.
 */
async function inBooks22(
  fyo: Fyo,
  declarations: Declaration[],
  entries: Map<string, EntryVat>,
  filed: FiledReturn[]
): Promise<(f: FiledReturn) => Set<string>> {
  if (!filed.some((f) => f.first.snapshot?.booksAt)) return () => new Set();
  const since = new Map<string, number>();
  for (const r of (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['name', 'referenceName'],
    filters: {
      referenceType: ModelNameEnum.JournalEntry,
      referenceName: ['in', [...entries.keys()]],
    },
  })) as { name: unknown; referenceName: string }[]) {
    const [at, no] = [since.get(r.referenceName), Number(r.name)];
    if (at === undefined || no < at) since.set(r.referenceName, no);
  }
  return ({ from, first: { snapshot } }) => {
    const { booksAt, declared } = snapshot ?? {};
    const its = declarations.filter((d) => {
      const entry = d.entry ?? '';
      return (
        booksAt &&
        !declared?.includes(d.number) &&
        (entries.get(entry)?.date ?? from) < from &&
        (since.get(entry) ?? Infinity) <= booksAt
      );
    });
    return new Set(its.flatMap((d) => d.slips.map((s) => s.name)));
  };
}

/** What a return has of slips where its record says it. */
function saidOf(
  declarations: Declaration[],
  { last }: FiledReturn
): Pick<FiledImports, 'answers' | 'known'> {
  if (last.slips?.length)
    return { answers: answersOf(declarations, last.slips) };
  const then = slipsKnown(last);
  return then
    ? {
        answers: answersOf(declarations, then.slips),
        ...(then.just ? { known: true as const } : {}),
      }
    : {};
}

/** By record: papers that were entered again have them too. */
const answersOf = (declarations: Declaration[], said: SlipAnswer[]) => {
  const of = new Map(said.map((x) => [x.slip, parseUnits(x.vat) ?? ZERO]));
  return new Map(
    declarations
      .flatMap((d) => d.slips)
      .flatMap((s) => {
        const vat = of.get(s.paper);
        return vat === undefined ? [] : [[s.name, vat] as const];
      })
  );
};

/** The slips that a return was told of, but for what it only asked about. */
function toldOf(
  declarations: Declaration[],
  { last: { snapshot } }: FiledReturn
): Pick<FiledImports, 'told'> {
  if (!snapshot) return {};
  const left = (snapshot.importsLeft ?? []).map(({ slip, vat, high }) => ({
    slip,
    vat: formatUnits(
      (parseUnits(vat) ?? ZERO) - (parseUnits(high ?? 0) ?? ZERO)
    ),
  }));
  return { told: answersOf(declarations, left) };
}

/** Null where no import has been declared: nothing is read differently. */
export async function customsOf(
  fyo: Fyo,
  by: {
    /** The first day of the filing period that has a day. */
    periodStart: (day: string) => string;
    filed: FiledReturn[];
    /** The record of a return that is made again; not one of `filed`. */
    again?: FiledReturn | null;
    today: string;
  }
): Promise<Customs | null> {
  const { declarations, unapproved, unchecked } = await customsRecords(fyo);
  if (!declarations.length && !unapproved.length) return null;
  const { periodStart, today, again } = by;
  const filed = [...by.filed, ...(again ? [again] : [])].sort((a, b) =>
    a.from.localeCompare(b.from)
  );
  const entries = await entryVatOf(
    fyo,
    declarations,
    await importVatAccounts(fyo)
  );
  const periodOf = (day: string) => {
    const from = periodStart(day);
    // A quarter if the month after its first one is in it too.
    return periodStart(addDays(from, 40)) === from
      ? `${from.slice(0, 4)}-Q${Math.ceil(Number(from.slice(5, 7)) / 3)}`
      : from.slice(0, 7);
  };
  const overdue = new Set<string>();
  for (const period of new Set(
    declarations.flatMap((d) => d.slips.map((s) => periodOf(s.day)))
  )) {
    const { kind, toDate } = vatPeriod(period);
    const due = (await returnDeadline(fyo, kind, toDate))?.dueOn;
    if (due && due < today) overdue.add(period);
  }
  // Those without a declaration can be on the same line of a filed return.
  const others =
    filed.length && companyCurrency(fyo) === 'VND'
      ? (await importVatOf(fyo, today))?.deductible ?? []
      : [];
  const in22 = await inBooks22(fyo, declarations, entries, filed);
  return customsFigures(declarations, entries, {
    unapproved,
    unchecked,
    periodOf,
    overdue: (period) => overdue.has(period),
    filed: filed.map((f) => ({
      period: f.period,
      claimed: filedLine(f.last, '24a'),
      ...saidOf(declarations, f),
      others: importVatIn(others, f.from, f.to).amount,
      ...toldOf(declarations, f),
      ...importsMoved(f, {
        all: by.filed,
        own: again ?? undefined,
        leftOut: [],
      }),
      in22: in22(f),
      // What was filed last, beside the return whose [22] is asked about.
      apart:
        filedDifference({ ...f.last, snapshot: f.first.snapshot })?.rest ??
        ZERO,
      ...(f === again ? { again: true as const } : {}),
    })),
  });
}
