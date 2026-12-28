/**
 * An import's papers (Vietnam, issue 403) as they were entered, and the rules
 * on them: which entry has a declaration's VAT, and which return that of which
 * slip. For a declared import nothing is guessed from payments; `importVat.ts`
 * guesses for the others only. `customs.ts` has the figures from both.
 *
 * - The entry of a declaration puts its VAT on 133; until one does, nothing of
 *   it is on a return or in the books.
 * - A slip shows that it was paid: only then can it be deducted (Law 48/2024,
 *   Art. 14(2)(a)).
 * - Whether a return that is over had it, its record says (filedReturns.ts).
 *   Without one it counts as on none once the return was due: rather too much
 *   tax than too little.
 */
import type { Fyo } from 'fyo';
import {
  CUSTOMS_BOOKING,
  CUSTOMS_DECLARATION,
  CUSTOMS_DECLARATION_LINE,
  CUSTOMS_SLIP,
} from 'models/regionalModels/vn/customs';
import { ModelNameEnum } from 'models/types';
import { above, least } from '../contractorTaxPaid';
import { parseUnits, Units, ZERO } from '../decimal';
import { ledgerDateToISO } from '../money';
import type { CountedPapers, PaperCheck } from './customsApproved';

const u = (v: unknown): Units => parseUnits(v ?? 0) ?? ZERO;
const sum = <T>(xs: T[], of: (x: T) => Units) =>
  xs.reduce((n, x) => n + of(x), ZERO);

/**
 * A preview until the accountant has answered VN-Q65: the VAT belongs on the
 * return of the later one of the slip's day and the declaration's.
 */
export const monthOf = (slip: string, declaration: string): string =>
  slip > declaration ? slip : declaration;

/**
 * A slip by what is on paper: a record is corrected by cancelling it and
 * entering it again, and then has another name.
 */
export const paperOf = (declarationNo: string, slipNo: string) =>
  `${declarationNo}/${slipNo}`;

export interface Slip {
  name: string;
  slipNo: string;
  /** By the numbers on it (`paperOf`): one entered again is the same. */
  paper: string;
  /** From this day on it can be deducted (`monthOf`). */
  day: string;
  vat: Units;
  /** The entry that paid it. */
  paidBy: string;
}
export interface Declaration {
  name: string;
  number: string;
  date: string;
  party: string;
  vat: Units;
  goods: {
    value: Units;
    duty: Units | null;
    otherTaxes: Units | null;
    vat: Units;
    bill: string | null;
    billLine: string | null;
    /** In the bill's own currency. */
    billShare: Units;
    /** It was cancelled after the declaration was entered. */
    billGone?: true;
  }[];
  /** The entry that its booking names, whether it still says so or not. */
  entry: string | null;
  slips: Slip[];
}

/** What a filed return says of VAT on imports, the first period first. */
export interface FiledImports {
  period: string;
  /** Its [24a], as filed; null where the record doesn't say, which isn't 0. */
  claimed: Units | null;
  /** What of it is of imports without a declaration, as `importVat.ts` has it. */
  others: Units;
  /** What its [38] has of VAT on imports, and what its [37] took back. */
  more?: Units;
  back?: Units;
  /** Of `more`, what was named for imports without a declaration. */
  moreOthers?: Units;
  /**
   * What its [38] has that Pacioli hadn't named: it can be of something that
   * is entered since (filedHigh.ts). From then on each later return has the
   * slips that it was told of: `told`, without what was only asked about.
   */
  higher?: Units;
  told?: Map<string, Units>;
  /**
   * The slips whose VAT is in its [22]: that came from the books, and their
   * entry was in these before anybody declared the import.
   */
  in22?: Set<string>;
  /**
   * How much more VAT was filed than its own return had then, beside imports,
   * [37] and [38]. Just the VAT of those slips: its filed [22] was without
   * them. Anything else but nothing: it can't be told, until the return of
   * their own period is recorded. Rounding (`ROUNDED`) counts as nothing.
   */
  apart?: Units;
  /** Its return is being made again: only what its first [22] had counts. */
  again?: true;
  /**
   * What the owner says its [24a] has of a slip, by the slip's name; 0 is none
   * of it. It goes before what the figures tell. With every slip of the period
   * answered, what is left of [24a] is of no slip. An import without a
   * declaration has only what is left of [24a] after these.
   */
  answers?: Map<string, Units>;
  /**
   * `answers` are all the slips that it had, by its record. Papers that came
   * later weren't on it, unless they are just what the ones that are gone since
   * had: then they were entered again.
   */
  known?: true;
}

/** Less than this between two amounts is rounding: 1,000 đồng. */
const ROUNDED = u(1000);
const apartBy = (a: Units, b: Units) => (a > b ? a - b : b - a);

/** Where the VAT of a slip is. */
export type Place =
  /** On the return of this period. */
  | { on: string }
  /** `due`: its return was due and isn't recorded. `left`: it left it out. */
  | { none: 'due' | 'left' }
  /**
   * The return of this period is recorded, and its [24a] doesn't tell, or its
   * [22] from the books.
   */
  | { asks: string; in22?: true }
  /** Recorded, and nobody was asked for its [24a]. */
  | { unsaid: string };

export interface Placed {
  place: Place;
  /**
   * Of one that is on no return of its own: what others have of it, in [24a]
   * or [38], or by their [22] from the books.
   */
  had: {
    in: string;
    vat: Units;
    by22?: true;
    /** The owner said so. */
    said?: true;
  }[];
}

/**
 * Pure. What the filed returns have of VAT on imports, and neither the imports
 * without a declaration nor the slips on their own return explain, is of the
 * slips that were left out, the oldest first. So nothing is named twice, also
 * when papers are entered late or entered again.
 */
export function placeSlips(
  slips: { name: string; vat: Units; period: string }[],
  filed: FiledImports[],
  /** Whether the return of a period was due before today. */
  overdue: (period: string) => boolean
): Map<string, Placed> {
  const places = new Map<string, Placed>();
  let left: { name: string; vat: Units; had: Placed['had'] }[] = [];
  const hadOf = (x: { had: Placed['had'] }) => sum(x.had, (h) => h.vat);
  let beyond = ZERO;
  /** What of it is missing for imports without a declaration: below zero. */
  let owed = ZERO;
  /** What the returns so far have in [38] that nobody had named. */
  let higher = ZERO;
  /** Of `owed`, what can be in that: the slips don't wait for it. */
  let aside = ZERO;
  /** What an [24a] has that is of no slip: a [37] takes this back first. */
  let spare = ZERO;
  const explained = () => beyond + aside <= sum(left, (x) => x.vat);
  /** Asked only because a return has more than is known. */
  let more: { of: Placed; on: string }[] = [];
  /** The same, of a return that has none of them. */
  let without: typeof left = [];
  /** A [37] took back all that was more: the returns have the others. */
  const settle = () => {
    if (!explained()) return;
    for (const { of, on } of more) of.place = { on };
    for (const x of without) {
      (places.get(x.name) as Placed).place = { none: 'left' };
      left.push(x);
    }
    more = [];
    without = [];
  };
  /** Deducted in a [22] from the books: on no other return, nor in [38]. */
  const inBooks = new Set<string>();
  const recorded = new Set(filed.flatMap((f) => (f.again ? [] : f.period)));
  for (const f of filed) {
    const theirs = slips.filter((s) => {
      const { place } = places.get(s.name) ?? {};
      return (
        f.in22?.has(s.name) && !inBooks.has(s.name) && !(place && 'on' in place)
      );
    });
    const apart = apartBy(f.apart ?? ZERO, ZERO);
    const beside = apartBy(
      f.apart ?? ZERO,
      sum(theirs, (s) => s.vat)
    );
    const same = apart < ROUNDED && apart <= beside;
    // Filed without them: they go the way of any other slip.
    const notHad = !same && beside < ROUNDED;
    for (const s of notHad ? [] : theirs) {
      // It can't be told: the record of their own period says it, if any.
      if (!same && recorded.has(s.period)) continue;
      const was = places.get(s.name);
      inBooks.add(s.name);
      // What [38] had of it is of the other ones that were left out.
      left = left.filter((x) => x.name !== s.name);
      without = without.filter((x) => x.name !== s.name);
      places.set(
        s.name,
        same
          ? {
              place: was?.place ?? { none: 'left' },
              had: [{ in: f.period, vat: s.vat, by22: true }],
            }
          : { place: { asks: f.period, in22: true }, had: [] }
      );
    }
    if (f.again) continue;
    const theirOwn = slips.filter(
      (s) => s.period === f.period && !inBooks.has(s.name)
    );
    /** Of a slip that no other return has whole, and no more than is left. */
    const answered = new Map<string, Units>();
    for (const s of slips) {
      const said = f.answers?.get(s.name);
      const of = left.find((x) => x.name === s.name);
      if (said === undefined || !(of || theirOwn.includes(s))) continue;
      const vat = least(above(said), s.vat - (of ? hadOf(of) : ZERO));
      answered.set(s.name, vat);
      if (of && vat > ZERO) of.had.push({ in: f.period, vat, said: true });
    }
    if (f.known) {
      const later = theirOwn.filter((s) => !answered.has(s.name));
      const gone = (f.claimed ?? ZERO) - sum([...answered.values()], (x) => x);
      const again = gone === sum(later, (s) => s.vat);
      for (const s of later) answered.set(s.name, again ? s.vat : ZERO);
    }
    const its = theirOwn.filter((s) => !answered.has(s.name));
    const all = sum(its, (s) => s.vat);
    const said = sum([...answered.values()], (x) => x);
    const leftOf24a = (f.claimed ?? ZERO) - said;
    // Just these slips: then the imports without a declaration have nothing.
    const just = all > ZERO && leftOf24a === all;
    const rest = leftOf24a - f.others;
    const own = just
      ? -f.others
      : answered.size && !its.length
      ? least(rest, ZERO)
      : rest;
    const ofNone = least(f.back ?? ZERO, spare);
    spare += (just ? ZERO : rest - own) - ofNone;
    beyond -= (f.back ?? ZERO) - ofNone;
    settle();
    // More than the ones left out so far explains: it can be of these too.
    const unclear = !explained();
    /**
     * Nothing of its [24a] is left for another slip: answered, or just the VAT
     * of the imports without a declaration.
     */
    const nil =
      f.claimed !== null && !just && (f.claimed === said || rest === ZERO);
    const none = !unclear && nil;
    const free = above(own) - (none ? ZERO : least(above(own), all));
    const more38 = f.more ?? ZERO;
    const lacks = owed + above(-own);
    higher += f.higher ?? ZERO;
    aside = least(above(lacks - (f.moreOthers ?? ZERO) - free), higher);
    owed = above(lacks - above(more38) - free);
    if (aside > owed) owed = aside;
    beyond += least(own, ZERO) + free + more38;
    for (const s of theirOwn) {
      const vat = answered.get(s.name);
      if (vat === undefined) continue;
      const isAll = vat === s.vat;
      const had: Placed['had'] =
        isAll || vat === ZERO ? [] : [{ in: f.period, vat, said: true }];
      places.set(s.name, {
        place: isAll ? { on: f.period } : { none: 'left' },
        had,
      });
      if (!isAll) left.push({ ...s, had });
    }
    // Those have it, so it is not looked for in any other.
    beyond += sum(left, (x) =>
      sum(
        x.had.filter((h) => h.said && h.in === f.period),
        (h) => h.vat
      )
    );
    const place: Place =
      f.claimed === null
        ? { unsaid: f.period }
        : !unclear && (just || own === all)
        ? { on: f.period }
        : none
        ? { none: 'left' }
        : { asks: f.period };
    for (const s of its) {
      const placed: Placed = { place, had: [] };
      places.set(s.name, placed);
      if ('asks' in place && (just || own >= all))
        more.push({ of: placed, on: f.period });
      if ('none' in place) left.push({ ...s, had: placed.had });
      if ('asks' in place && nil) without.push({ ...s, had: placed.had });
    }
    settle();
    // What the owner says that a later return has isn't looked for here.
    const later = (x: { name: string }) =>
      sum(filed.slice(filed.indexOf(f) + 1), (g) =>
        above(g.answers?.get(x.name) ?? ZERO)
      );
    const roomOf = (x: { name: string; vat: Units; had: Placed['had'] }) =>
      above(x.vat - hadOf(x) - later(x));
    let change =
      least(
        above(beyond + aside),
        sum(left, (x) => hadOf(x) + roomOf(x))
      ) - sum(left, hadOf);
    // Just what one of them has, or lacks: that one.
    const sureOf = (x: typeof left[number]) =>
      f.told && higher > ZERO
        ? least(roomOf(x), f.told.get(x.name) ?? ZERO)
        : roomOf(x);
    const one = left.find(
      (x) => change === (change > ZERO ? sureOf(x) : -hadOf(x))
    );
    const next = change > ZERO ? left : [...left].reverse();
    // First what the return was sure of, then what it only asked about.
    const parts = (one ? [one] : next).map((x) => ({ x, of: sureOf }));
    if (change > ZERO && !one)
      parts.push(...next.map((x) => ({ x, of: roomOf })));
    for (const { x, of } of parts) {
      const vat =
        change > ZERO ? least(change, of(x)) : -least(-change, hadOf(x));
      if (vat !== ZERO) x.had.push({ in: f.period, vat });
      change -= vat;
    }
  }
  // A later [37] took back more than is gone since: so much of what still
  // stands, the last one first, is on no return any more.
  let short = above(-beyond - owed);
  for (const s of [...slips].reverse()) {
    const { place } = places.get(s.name) ?? {};
    if (short === ZERO || !place || !('on' in place)) continue;
    const off = least(short, s.vat);
    short -= off;
    places.set(s.name, {
      place: { none: 'left' },
      had: off < s.vat ? [{ in: place.on, vat: s.vat - off }] : [],
    });
  }
  for (const s of slips)
    if (!places.has(s.name))
      places.set(s.name, {
        place: overdue(s.period) ? { none: 'due' } : { on: s.period },
        had: [],
      });
  return places;
}

/** The records that stand: approved, and not cancelled. */
async function standing(fyo: Fyo, schemaName: string, fields: string[]) {
  return (await fyo.db.getAllRaw(schemaName, {
    fields: ['name', 'created', ...fields],
    filters: { submitted: true, cancelled: false },
  })) as Record<string, unknown>[];
}

type Rows = Record<string, unknown>[];
/** Pure. What was approved as it is; of all else, whose it is. */
function countedOf(
  counted: CountedPapers,
  read: { stand: Rows; lines: Rows; bookings: Rows; slips: Rows }
) {
  const numbers = new Map(
    read.stand.map((d) => [String(d.name), String(d.declarationNo)])
  );
  const unapproved = new Set<string>();
  const unchecked = new Set<string>();
  /** Whether it counts; of what can't be checked, or doesn't, whose it is. */
  const counts = (check: PaperCheck, declaration: unknown) => {
    const no = numbers.get(String(declaration));
    if (check !== 'checked' && no !== undefined)
      (check ? unchecked : unapproved).add(no);
    return !!check;
  };
  const all = read.stand.filter((d) =>
    counts(
      counted.check(CUSTOMS_DECLARATION, d, {
        goods: read.lines.filter((l) => l.parent === d.name),
      }),
      d.name
    )
  );
  const of = new Map(all.map((d) => [String(d.name), d]));
  const its =
    (schemaName: typeof CUSTOMS_BOOKING | typeof CUSTOMS_SLIP) =>
    (r: Record<string, unknown>) => {
      const declaration = of.get(String(r.declaration));
      return (
        !!declaration &&
        counts(counted.check(schemaName, r, { declaration }), r.declaration)
      );
    };
  return {
    all,
    bookings: read.bookings.filter(its(CUSTOMS_BOOKING)),
    slips: read.slips.filter(its(CUSTOMS_SLIP)),
    unapproved: [...unapproved].sort(),
    unchecked: [...unchecked].sort(),
  };
}

export interface CustomsRecords {
  /** By day. */
  declarations: Declaration[];
  /**
   * The numbers of declarations that stand, but that no person approved as
   * they are, or whose booking or slip nobody did: that isn't counted.
   */
  unapproved: string[];
  /** Counted, but approved with a key replaced since: it can't be checked. */
  unchecked: string[];
}

export const customsDeclarations = async (fyo: Fyo): Promise<Declaration[]> =>
  (await customsRecords(fyo)).declarations;

/**
 * All declarations that stand and count, with their booking and their slips:
 * of these only what an entry that stands has paid.
 */
export async function customsRecords(fyo: Fyo): Promise<CustomsRecords> {
  const none = { declarations: [], unapproved: [], unchecked: [] };
  if (!fyo.schemaMap[CUSTOMS_DECLARATION]) return none;
  const stand = await standing(fyo, CUSTOMS_DECLARATION, [
    'declarationNo',
    'date',
    'party',
  ]);
  if (!stand.length) return none;
  const [lines, allBookings, allSlips] = await Promise.all([
    fyo.db.getAllRaw(CUSTOMS_DECLARATION_LINE, {
      fields: [
        'parent',
        'goods',
        'customsValue',
        'duty',
        'otherTaxes',
        'vat',
        'bill',
        'billLine',
        'billShare',
        'idx',
      ],
      orderBy: 'idx',
      order: 'asc',
    }) as Promise<Record<string, unknown>[]>,
    standing(fyo, CUSTOMS_BOOKING, ['declaration', 'entry']),
    standing(fyo, CUSTOMS_SLIP, [
      'slipNo',
      'date',
      'declaration',
      'vat',
      'duty',
      'otherTaxes',
      'paidBy',
    ]),
  ]);
  // Loaded here: the approvals reach the tools, which import this.
  const { approvedPapers } = await import('./customsApproved');
  const { all, bookings, slips, unapproved, unchecked } = countedOf(
    await approvedPapers(fyo),
    { stand, lines, bookings: allBookings, slips: allSlips }
  );
  const paid = new Set(
    slips.length
      ? (
          (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
            fields: ['name'],
            filters: {
              name: ['in', [...new Set(slips.map((s) => String(s.paidBy)))]],
              submitted: true,
              cancelled: false,
            },
          })) as { name: string }[]
        ).map((e) => e.name)
      : []
  );
  const bills = [...new Set(lines.flatMap((l) => (l.bill ? [l.bill] : [])))];
  const gone = new Set(
    bills.length
      ? (
          (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
            fields: ['name'],
            filters: { name: ['in', bills as string[]], cancelled: true },
          })) as { name: string }[]
        ).map((b) => b.name)
      : []
  );
  const optional = (v: unknown) => (String(v ?? '') === '' ? null : u(v));
  const text = (v: unknown) => String(v ?? '') || null;
  const entryOf = new Map(
    bookings.map((b) => [String(b.declaration), String(b.entry)])
  );
  const by = (rows: Record<string, unknown>[], key: string) => {
    const of = new Map<string, Record<string, unknown>[]>();
    for (const r of rows) {
      const its = of.get(String(r[key]));
      if (its) its.push(r);
      else of.set(String(r[key]), [r]);
    }
    return of;
  };
  const linesOf = by(lines, 'parent');
  const slipsOf = by(
    slips.filter((s) => paid.has(String(s.paidBy))),
    'declaration'
  );
  const declarations = all
    .map((d): Declaration => {
      const name = String(d.name);
      const date = ledgerDateToISO(d.date) ?? '';
      const goods = (linesOf.get(name) ?? []).map((l) => ({
        value: u(l.customsValue),
        duty: optional(l.duty),
        otherTaxes: optional(l.otherTaxes),
        vat: u(l.vat),
        bill: text(l.bill),
        billLine: text(l.billLine),
        billShare: u(l.billShare),
        ...(gone.has(String(l.bill)) ? { billGone: true as const } : {}),
      }));
      return {
        name,
        number: String(d.declarationNo),
        date,
        party: String(d.party),
        vat: sum(goods, (g) => g.vat),
        goods,
        entry: entryOf.get(name) ?? null,
        slips: (slipsOf.get(name) ?? [])
          .map((s) => ({
            name: String(s.name),
            slipNo: String(s.slipNo),
            paper: paperOf(String(d.declarationNo), String(s.slipNo).trim()),
            day: monthOf(ledgerDateToISO(s.date) ?? '', date),
            vat: u(s.vat),
            paidBy: String(s.paidBy),
          }))
          .sort(
            (a, b) =>
              a.day.localeCompare(b.day) || a.slipNo.localeCompare(b.slipNo)
          ),
      };
    })
    .sort(
      (a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number)
    );
  return { declarations, unapproved, unchecked };
}

/** An entry's part that is VAT on imports, and its day. */
export interface EntryVat {
  date: string;
  /**
   * What it puts on 133 for imports. Null on books in another currency: the
   * papers are in đồng, so whether it is enough can't be told.
   */
  input: Units | null;
}

/**
 * Pure. The declarations whose entry has their VAT on 133. Those that name one
 * entry count together: is it short, each of them waits, as nobody can say
 * whose the missing part is.
 */
export function bookedOf(
  declarations: Declaration[],
  entries: Map<string, EntryVat>
): Set<string> {
  const booked = new Set<string>();
  const by = new Map<string, Declaration[]>();
  for (const d of declarations)
    if (d.entry) by.set(d.entry, [...(by.get(d.entry) ?? []), d]);
  for (const [entry, theirs] of by) {
    const its = entries.get(entry);
    if (!its) continue;
    if (its.input === null || its.input >= sum(theirs, (d) => d.vat))
      for (const d of theirs) booked.add(d.name);
  }
  return booked;
}

/**
 * Pure. What of an entry belongs to declared imports, so that nothing is
 * guessed of it: what it books for them, and what it pays for their slips. A
 * payment is theirs also while their entry is missing.
 */
export function declaredIn(
  declarations: Declaration[],
  booked: Set<string>
): { booked: Map<string, Units>; paid: Map<string, Units> } {
  const of = {
    booked: new Map<string, Units>(),
    paid: new Map<string, Units>(),
  };
  const add = (to: Map<string, Units>, entry: string, v: Units) =>
    to.set(entry, (to.get(entry) ?? ZERO) + v);
  for (const d of declarations) {
    if (d.entry && booked.has(d.name)) add(of.booked, d.entry, d.vat);
    for (const s of d.slips) add(of.paid, s.paidBy, s.vat);
  }
  return of;
}
