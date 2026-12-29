/**
 * Issue 391: which entries took the VAT of foreign contractors' bills off 1331
 * again. No return deducts that VAT, so the tax calendar takes it off the
 * books' credit; once an entry has done so, it is taken off no more.
 *
 * Taken wrongly for a contractor's, the company's own VAT would make the
 * credit too high, and the calendar would ask for too little. So:
 * - an entry linked to a bill is about that bill;
 * - one that names a party is about that party's bills, and so is one linked to
 *   a bill of a contractor without VAT, or to an entry that names them: the VAT
 *   is what is withheld for them;
 * - one that says neither is a contractor's only when its amount is what is
 *   left of one bill, or of all, no bill of the company's own has that VAT,
 *   and it is no refund: nothing goes to cash, a bank, a receivable or
 *   another tax. The calendar asks about it either way (`asks`).
 *
 * An entry that puts VAT on 1331 is read in the same way: it books what was
 * withheld for the contractor it names or links to. One that says neither does
 * so only when the amount is what was withheld, by then or later. One that takes
 * such a booking off again is read by its amount too. A contractor's bill with
 * VAT that a return deducts, such as on imports, can mean either: by the amount.
 *
 * What is set off against 33311 in the entry isn't taken off: the return asks
 * for that VAT all the same.
 */
import type { Fyo } from 'fyo';
import { booksCurrency } from 'models/regionalModels/vn/vndFigures';
import { ModelNameEnum } from 'models/types';
import { carLimitHistory } from './carLimitAnswers';
import { carEntryNames, carLimitEntries } from './carLimitEntries';
import { ownVatEntries } from './contractorTax';
import { above, least } from './contractorTaxPaid';
import { parseUnits, Units, ZERO } from './decimal';
import { ledgerDateToISO } from './money';
import { importVatAccounts } from './vat/importVat';
import type { BillLeftOut } from './vatContractorBills';

const u = (v: unknown): Units => parseUnits(String(v ?? 0)) ?? ZERO;
const sum = (all: Units[]) => all.reduce((n, x) => n + x, ZERO);

/** An entry that doesn't say whose VAT it is about, and what it counts as. */
export interface UnnamedVatEntry {
  name: string;
  date: string;
  amount: Units;
  countedAs: 'contractors' | 'own';
  /** It put VAT on 1331; else it took some off. */
  on?: true;
  /** `about` names contractors, as it can be VAT withheld for them. */
  withheld?: true;
  /** It has links, and they don't say whose. */
  linked?: true;
  /** The bills it can be about, or the contractors (`on`, `withheld`). */
  about: string[];
  /** It can be VAT that another entry has put on 1331 already (issue 402). */
  twice?: true;
}

/**
 * What an entry does to VAT withheld for a contractor: withholds it, books it
 * on 1331 (`booked`), or takes a booking back, which gives the VAT its own day
 * of withholding again and not the entry's. `withBooking` is withheld and on
 * 1331 at once, so only a later entry that takes the booking back shows it.
 */
export interface WithheldMove {
  date: string;
  party: string;
  /** Above zero. */
  amount: Units;
  what: 'withheld' | 'withBooking' | 'booked' | 'takenBack';
  /** Of VAT withheld that day: whether a return deducts it. */
  deducted: boolean;
}

export interface VatOff1331 {
  taken: { date: string; amount: Units }[];
  asks: UnnamedVatEntry[];
  /**
   * What is on 1331 for a contractor beyond the VAT withheld, by the days it
   * changes: no return deducts it before it is withheld.
   */
  ahead: { date: string; party: string; amount: Units }[];
  /** The VAT withheld, booked and taken back, in the entries' order. */
  moves: WithheldMove[];
  /**
   * Entries with money or another tax on them, or a debit besides 1331: such
   * as a purchase. An entry that deducts VAT withheld takes it out of a cost.
   */
  notOnlyVat: Set<string>;
  /** Entries with a link, to whatever. */
  withLink: Set<string>;
}

interface Entry {
  name: string;
  date: string;
  /** Off 1331; below zero: put on it. */
  off: Units;
  /** Off 33311. */
  out: Units;
  refund: boolean;
  /** The cash, bank, receivable or tax accounts on it. */
  money: Set<string>;
  /** Against another tax, such as VAT on imports: the company's own. */
  taxed: boolean;
  /** The same, the other way round. */
  toTax: boolean;
  /** An account besides 1331 and 33311 is debited, such as a cost. */
  debits: boolean;
  /** It says of nothing whose it was. */
  opening: boolean;
  /** By party, what is debited to it. */
  parties: Map<string, Units>;
}

export async function contractorVatOff1331(
  fyo: Fyo,
  { output, inputs }: { output: string[]; inputs: string[] },
  /** The bills no return deducts; below zero for a debit note. */
  bills: BillLeftOut[],
  /** The last day read. */
  asOf: string,
  /** The contractors whose VAT is withheld. */
  withheldFor: Set<string>,
  /** Whether a return deducts what is withheld for them on that day. */
  deducts: (party: string, date: string) => boolean
): Promise<VatOff1331> {
  const ans: VatOff1331 = {
    taken: [],
    asks: [],
    ahead: [],
    moves: [],
    notOnlyVat: new Set(),
    withLink: new Set(),
  };
  if (!bills.length && !withheldFor.size) return ans;
  // One that records a sale beside a contractor's cost withholds nothing.
  const own = await ownVatEntries(fyo, output);
  // Issue 381: a car's VAT over the limit is the company's own.
  const cars = carEntryNames(
    await carLimitEntries(
      fyo,
      { output, inputs },
      await carLimitHistory(fyo),
      booksCurrency(fyo) !== 'VND'
    )
  );
  const entries = (await vatEntries(fyo, output, inputs))
    .filter((e) => e.date <= asOf && !cars.has(e.name))
    .map((e) => (e.out < ZERO && own.has(e.name) ? { ...e, out: ZERO } : e));
  for (const e of entries)
    if (e.debits || e.money.size) ans.notOnlyVat.add(e.name);
  const theirs = new Set(bills.map((b) => b.invoice));
  const links = await billLinks(fyo);
  links.forEach((_, name) => ans.withLink.add(name));
  const ownBills = await ownBillsVat(fyo, inputs, theirs);
  const saidBy = await linksSay(
    fyo,
    entries,
    links,
    bills,
    ownBills,
    withheldFor
  );

  const waiting = [...bills].sort((a, b) => a.date.localeCompare(b.date));
  /** What is left of each bill on 1331, the oldest first. */
  const open: { invoice: string; party: string; vat: Units }[] = [];
  /** Takes up to `amount` off these bills; what it took. */
  const takeOff = (amount: Units, of: (b: typeof open[number]) => boolean) => {
    let rest = above(amount);
    for (const b of open.filter(of)) {
      const part = least(b.vat, rest);
      b.vat -= part;
      rest -= part;
    }
    return above(amount) - rest;
  };
  /**
   * By contractor, what entries put on 1331 beyond the VAT withheld. An entry
   * that takes some off takes that back first: it was booked twice, or for VAT
   * that wasn't withheld. An opening entry says of nothing whose it was.
   */
  const surplus = new Map<string, Units>();
  const notSurplus = (party: string, amount: Units) => {
    const now = surplus.get(party) ?? ZERO;
    const back = least(amount, above(now));
    surplus.set(party, now - back);
    return amount - back;
  };

  /** By contractor, the withheld VAT that is on 1331 as well. */
  const held = new Map<string, Units>();
  /** By contractor, taken off with nothing there: only an entry undoes it. */
  const early = new Map<string, Units>();
  /** By bill, taken off with a link to it before its day. */
  const beforeBill = new Map<string, Units>();
  const add = (to: Map<string, Units>, key: string, amount: Units) =>
    void to.set(key, (to.get(key) ?? ZERO) + amount);
  /** Takes up to `amount` out of it; what it took. */
  const use = (from: Map<string, Units>, key: string, amount: Units) => {
    const part = least(from.get(key) ?? ZERO, amount);
    add(from, key, -part);
    return part;
  };
  /** Withheld, and booked no more, by the entry being read. */
  const withheld = new Map<string, Units>();
  const unbooked = new Map<string, Units>();
  /** By contractor, the amounts withheld and booked, one by one. */
  const amounts = new Map<string, Set<Units>>();
  const note = (party: string, amount: Units) =>
    void amounts.set(party, (amounts.get(party) ?? new Set()).add(amount));
  /** Whether it is all of this, or one of the amounts in it. */
  const fitsIn = (all: Units, party: string, amount: Units) =>
    amount === all || (amount < all && !!amounts.get(party)?.has(amount));
  /** What an entry withheld for a contractor and put on 1331 for them. */
  const enter = (party: string, out: Units, onto: Units) => {
    note(party, out);
    note(party, onto);
    add(withheld, party, out);
    const was = surplus.get(party) ?? ZERO;
    const rest = onto - use(early, party, onto);
    const now = was - out;
    add(held, party, least(above(was), out) + least(above(-now), rest));
    surplus.set(party, now + rest);
  };
  /**
   * An entry took it off for a contractor: first what was booked beyond what
   * was withheld. Then what was withheld is not booked any more, and a return
   * deducts it all the same.
   */
  const beyond = (party: string, off: Units) => {
    const amount = notSurplus(party, off);
    const part = use(held, party, amount);
    add(surplus, party, -part);
    add(unbooked, party, part);
    add(early, party, amount - part);
  };
  const arrive = ({ invoice, party, date, vat, returnOf }: BillLeftOut) => {
    if (vat <= ZERO) return takeOff(-vat, (b) => b.invoice === returnOf);
    const part = use(beforeBill, invoice, vat);
    if (part > ZERO) ans.taken.push({ date, amount: part });
    open.push({ invoice, party, vat: vat - part });
  };

  const noted = new Map<string, Units>();
  const noteSurplus = (party: string, date: string) => {
    const was = noted.get(party) ?? ZERO;
    const now = surplus.get(party) ?? ZERO;
    const out = withheld.get(party) ?? ZERO;
    const back = unbooked.get(party) ?? ZERO;
    withheld.delete(party);
    unbooked.delete(party);
    if (!withheldFor.has(party)) return;
    noted.set(party, now);
    if (above(now) !== above(was))
      ans.ahead.push({ date, party, amount: above(now) - above(was) });
    const deducted = deducts(party, date);
    const move = (what: WithheldMove['what'], amount: Units) => {
      if (amount > ZERO)
        ans.moves.push({ date, party, amount, what, deducted });
    };
    // On 1331 now of what is withheld: its own first, then of earlier entries.
    const onto = out + back - (above(-now) - above(-was));
    const own = least(out, onto);
    move('withBooking', own);
    move('withheld', out - own);
    move('takenBack', back);
    move('booked', onto - own);
  };
  const unbookedOf = (party: string) => above(-(surplus.get(party) ?? ZERO));
  const fitsUnbooked = (party: string, amount: Units) =>
    withheldFor.has(party) && fitsIn(unbookedOf(party), party, amount);
  /** Whose it is by the amount: what waits, else one booked twice or ahead. */
  const byAmount = (of: string[], amount: Units) =>
    of.find((p) => fitsUnbooked(p, amount)) ??
    of.find((p) => withheldFor.has(p) && amounts.get(p)?.has(amount));
  /** On 1331 for a contractor: of what is withheld, and booked ahead of it. */
  const heldFor = (party: string) => held.get(party) ?? ZERO;
  const aheadFor = (party: string) => above(surplus.get(party) ?? ZERO);
  const fitsBooked = (party: string, amount: Units) =>
    aheadFor(party) === amount ||
    fitsIn(heldFor(party) + aheadFor(party), party, amount);
  /** Entries that put VAT on 1331 and don't say whose. */
  interface Unsaid {
    name: string;
    date: string;
    amount: Units;
    linked?: true;
  }
  const unsaid = new Set<Unsaid>();
  /** Of them, linked to none of these: asked only if a withholding fits. */
  const saidOwn = new Set<Unsaid>();
  const booked = (x: Unsaid, party: string) => {
    enter(party, ZERO, x.amount);
    ans.asks.push({
      ...x,
      on: true,
      countedAs: 'contractors',
      about: [party],
    });
    unsaid.delete(x);
  };
  for (const e of entries) {
    while (waiting.length && waiting[0].date <= e.date) {
      arrive(waiting.shift()!);
    }
    const said = saidBy(e);
    // Its own lines say it, unless only its links name a contractor.
    const lines = [...e.parties.keys()];
    const named =
      !lines.some((p) => withheldFor.has(p)) &&
      said.parties.some((p) => withheldFor.has(p))
        ? []
        : lines;
    const linked = links.get(e.name) ?? {
      bills: [],
      entries: [],
      others: false,
    };
    const on = above(-e.off);
    if (named.length > 1 && !e.opening) {
      // Each by its own lines.
      const paid = named.reduce((n, p) => n + above(e.parties.get(p)!), ZERO);
      let rest = on;
      for (const party of named) {
        const its = e.parties.get(party)!;
        const part = least(above(-its), rest);
        rest -= part;
        const out = paid ? (above(-e.out) * above(its)) / paid : ZERO;
        enter(party, out, part);
      }
    } else if (!named.length && on > ZERO && !e.opening) {
      const [only] = said.parties.length === 1 ? said.parties : [];
      // The amount is a contractor's, and not of the one that the link names:
      // the link can be the wrong one.
      const fits =
        only !== undefined && byAmount([only], on)
          ? undefined
          : byAmount([...withheldFor], on);
      const wrong = !e.taxed && !!fits && (only !== undefined || said.own);
      if (wrong) {
        booked({ name: e.name, date: e.date, amount: on, linked: true }, fits);
        noteSurplus(fits, e.date);
      } else if (only !== undefined && withheldFor.has(only)) {
        enter(only, ZERO, on);
        noteSurplus(only, e.date);
      } else if (said.own || only !== undefined) {
        // Nothing is withheld for whom it names. It can fit one later.
        if (e.taxed) continue;
        const x = {
          name: e.name,
          date: e.date,
          amount: on,
          linked: true as const,
        };
        unsaid.add(x);
        saidOwn.add(x);
      } else if (!e.taxed) {
        const x: Unsaid = {
          name: e.name,
          date: e.date,
          amount: on,
          ...(said.parties.length || said.either.length
            ? { linked: true as const }
            : {}),
        };
        unsaid.add(x);
        const party = byAmount([...withheldFor], on);
        if (party) {
          booked(x, party);
          noteSurplus(party, e.date);
        }
      }
    } else if (named.length && !e.opening)
      enter(
        named[0],
        above(-e.out) - least(above(e.out), above(-e.parties.get(named[0])!)),
        above(-e.off)
      );
    // What was withheld now can be on 1331 already.
    if (e.out < ZERO)
      for (const party of named.filter((p) => withheldFor.has(p)))
        for (const x of [...unsaid])
          if (fitsUnbooked(party, x.amount)) {
            booked(x, party);
            ans.ahead.push(
              { date: x.date, party, amount: x.amount },
              { date: e.date, party, amount: -x.amount }
            );
          }
    for (const party of named) noteSurplus(party, e.date);
    const off = e.off - least(above(e.off), above(e.out));
    if (off <= ZERO) continue;

    const ofThem = linked.bills.filter((b) => theirs.has(b));
    /** Whose it is: by its own lines, else by its links. */
    const whose =
      named.length || said.parties.length !== 1
        ? named
        : said.parties.filter((p) => withheldFor.has(p));
    const byLine = named.some((p) => withheldFor.has(p));
    const left = open.filter((b) => b.vat > ZERO);
    const onBooksFor = (p: string) =>
      heldFor(p) +
      aheadFor(p) +
      sum(left.filter((b) => b.party === p).map((b) => b.vat));
    const isTheirs = (p: string) =>
      fitsBooked(p, off) || left.some((b) => b.party === p && b.vat === off);
    const fitsOther = [...withheldFor].some(isTheirs);
    // As above, or less of theirs is on 1331, and something of others is.
    const wrong =
      !named.length &&
      !ofThem.length &&
      ((said.own && !e.refund) ||
        (whose.length === 1 &&
          (onBooksFor(whose[0]) < off || (!isTheirs(whose[0]) && fitsOther)) &&
          [...withheldFor].some(
            (p) => p !== whose[0] && onBooksFor(p) > ZERO
          )));
    const mixed = wrong || (said.own && !byLine);
    let amount = ZERO;
    if (mixed) {
      // Bills of both, or a link that can be the wrong one.
    } else if (ofThem.length) {
      amount = takeOff(off, (b) => ofThem.includes(b.invoice));
      const later = waiting.find((b) => ofThem.includes(b.invoice));
      if (later) add(beforeBill, later.invoice, off - amount);
      else if (whose.length === 1) beyond(whose[0], off - amount);
    } else if (whose.length) {
      for (const party of whose) {
        // With others on the entry, no more than its own lines say.
        const its = whose.length === 1 ? off : above(e.parties.get(party)!);
        const rest = least(notSurplus(party, its), off - amount);
        const part = takeOff(rest, (b) => b.party === party);
        beyond(party, rest - part);
        amount += part;
      }
    }
    if (!mixed && (ofThem.length || whose.length)) {
      if (amount > ZERO) ans.taken.push({ date: e.date, amount });
      for (const party of whose) noteSurplus(party, e.date);
      continue;
    }

    // It doesn't say whose VAT it was.
    if (e.refund && !wrong) continue;
    const other = [...unsaid].find((x) => x.amount === off);
    if (other) {
      // What an entry like it put there: nothing is left of either.
      unsaid.delete(other);
      continue;
    }
    const isOwn = ownBills.some((b) => b.vat === off && b.date <= e.date);
    /** The amount is that of a linked bill of the company's own as well. */
    const ownLinked = ownBills.some(
      (b) => b.vat === off && linked.bills.includes(b.invoice)
    );
    const canFit = !isOwn && !linked.others;
    const all = sum(left.map((b) => b.vat));
    const one = left.find((b) => b.vat === off);
    const canBeBills = ofThem.length ? !ownLinked : canFit;
    const fitting = !canBeBills ? [] : one ? [one] : off === all ? left : [];
    const its =
      canFit && !fitting.length
        ? [...withheldFor].find((p) => fitsBooked(p, off))
        : undefined;
    const x = {
      name: e.name,
      date: e.date,
      amount: off,
      ...(wrong || said.parties.length || said.either.length
        ? { linked: true as const }
        : {}),
    };
    if (fitting.length) {
      ans.asks.push({
        ...x,
        countedAs: 'contractors',
        about: fitting.map((b) => b.invoice),
      });
      takeOff(off, (b) => fitting.includes(b));
      ans.taken.push({ date: e.date, amount: off });
    } else if (its) {
      ans.asks.push({
        ...x,
        withheld: true,
        countedAs: 'contractors',
        about: [its],
      });
      beyond(its, off);
      noteSurplus(its, e.date);
    } else {
      // No more than the VAT on the company's own bill that it links to.
      const own = sum(
        ownBills
          .filter((b) => linked.bills.includes(b.invoice))
          .map((b) => b.vat)
      );
      if (wrong && off <= own) continue;
      const about = left.length
        ? left.map((b) => b.invoice)
        : [...withheldFor].filter((p) => heldFor(p) + aheadFor(p) > ZERO);
      if (about.length)
        ans.asks.push({
          ...x,
          ...(left.length ? {} : { withheld: true as const }),
          countedAs: 'own',
          about,
        });
    }
  }
  waiting.forEach(arrive);
  for (const x of unsaid) {
    if (saidOwn.has(x)) continue;
    // Theirs is all on 1331, and no more than that: this is the company's own.
    const about = new Set([
      ...[...withheldFor].filter((p) => (surplus.get(p) ?? ZERO) !== ZERO),
      ...bills.filter((b) => b.vat === x.amount).map((b) => b.party),
    ]);
    if (about.size)
      ans.asks.push({ ...x, on: true, countedAs: 'own', about: [...about] });
  }
  ans.asks.sort((a, b) => a.date.localeCompare(b.date));
  for (const x of ans.asks) if (maybeTwice(x, ans.ahead)) x.twice = true;
  return ans;
}

/**
 * Issue 402: whether more was on 1331 for the contractor than was withheld, by
 * at least this entry, at the end of its month or of a later one. The last day
 * read isn't enough: VAT withheld since hides it there, and that month asks
 * about its own. Within a month, an entry can come before its withholding.
 */
export function maybeTwice(
  x: UnnamedVatEntry,
  ahead: VatOff1331['ahead']
): boolean {
  if (!x.on || x.countedAs !== 'contractors') return false;
  const monthOf = (day: string) => day.slice(0, 7);
  return x.about.some((party) => {
    const its = ahead.filter((a) => a.party === party);
    const months = new Set([x.date, ...its.map((a) => a.date)].map(monthOf));
    return [...months].some(
      (month) =>
        month >= monthOf(x.date) &&
        sum(its.filter((a) => monthOf(a.date) <= month).map((a) => a.amount)) >=
          x.amount
    );
  });
}

/**
 * The refunds of the company's own input VAT: what entries take off 1331 into
 * cash, a bank, a receivable or another tax. Not what is set off against 33311
 * in the entry, nor an entry about a contractor. One the other way round, with
 * the same amount and account, takes an earlier one back: below zero. But not
 * one that books VAT on imports (issue 403): that is new VAT, also when the
 * amount is that of an earlier import that was taken back.
 */
export async function vatRefunds(
  fyo: Fyo,
  { output, inputs }: { output: string[]; inputs: string[] },
  contractors: Set<string>,
  bills: BillLeftOut[]
): Promise<{ name: string; date: string; amount: Units }[]> {
  const all = await vatEntries(fyo, output, inputs);
  const entries = all.filter(
    (e) => ![...e.parties.keys()].some((p) => contractors.has(p))
  );
  if (!entries.some((e) => e.refund)) return [];
  const theirs = new Set(bills.map((b) => b.invoice));
  const links = await billLinks(fyo);
  const saidBy = await linksSay(
    fyo,
    all,
    links,
    bills,
    await ownBillsVat(fyo, inputs, theirs),
    contractors
  );
  const imports = await importVatAccounts(fyo);
  const ans: { name: string; date: string; amount: Units }[] = [];
  const open: { amount: Units; money: Set<string> }[] = [];
  for (const e of entries) {
    if (links.get(e.name)?.bills.some((b) => theirs.has(b))) continue;
    const { withheld, own } = saidBy(e);
    if (!own && withheld.length === 1 && contractors.has(withheld[0])) continue;
    const amount = above(e.off - above(e.out));
    if (e.refund && amount > ZERO) {
      ans.push({ name: e.name, date: e.date, amount });
      open.push({ amount, money: e.money });
      continue;
    }
    if ([...e.money].some((a) => imports.has(a))) continue;
    const back = open.findIndex(
      (x) => x.amount === -e.off && [...e.money].some((a) => x.money.has(a))
    );
    if (back < 0) continue;
    ans.push({ name: e.name, date: e.date, amount: e.off });
    open.splice(back, 1);
  }
  return ans;
}

/** The journal entries on 33311 or 1331, the first one first. */
async function vatEntries(
  fyo: Fyo,
  output: string[],
  inputs: string[]
): Promise<Entry[]> {
  const read = async (filters: Record<string, unknown>) =>
    (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'party', 'referenceName', 'date', 'debit', 'credit'],
      filters: {
        referenceType: ModelNameEnum.JournalEntry,
        reverted: false,
        ...filters,
      } as never,
    })) as {
      account: string;
      party?: string | null;
      referenceName: string;
      date: unknown;
      debit: unknown;
      credit: unknown;
    }[];
  const names = new Set(
    (await read({ account: ['in', [...output, ...inputs]] })).map(
      (r) => r.referenceName
    )
  );
  if (!names.size) return [];
  const openings = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
        fields: ['name'],
        filters: { entryType: 'Opening Entry' },
      })) as { name: string }[]
    ).map((r) => r.name)
  );
  const accounts = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'accountType', 'accountNumber'],
  })) as {
    name: string;
    accountType?: string | null;
    accountNumber?: string | null;
  }[];
  // Cash, banks, receivables, and the other taxes that a refund can pay.
  const refunds = new Set(
    accounts
      .filter(
        (a) =>
          !output.includes(a.name) &&
          !inputs.includes(a.name) &&
          (['Bank', 'Cash', 'Receivable'].includes(a.accountType ?? '') ||
            /^(1[123]|333)/.test(a.accountNumber ?? ''))
      )
      .map((a) => a.name)
  );
  const taxes = new Set(
    accounts
      .filter((a) => refunds.has(a.name) && /^333/.test(a.accountNumber ?? ''))
      .map((a) => a.name)
  );
  const entries = new Map<string, Entry>();
  for (const r of await read({ referenceName: ['in', [...names]] })) {
    const debit = u(r.debit) - u(r.credit);
    const e = entries.get(r.referenceName) ?? {
      name: r.referenceName,
      date: ledgerDateToISO(r.date) ?? '',
      off: ZERO,
      out: ZERO,
      refund: false,
      money: new Set<string>(),
      taxed: false,
      toTax: false,
      debits: false,
      opening: openings.has(r.referenceName),
      parties: new Map<string, Units>(),
    };
    if (refunds.has(r.account)) e.money.add(r.account);
    if (
      debit > ZERO &&
      !output.includes(r.account) &&
      !inputs.includes(r.account)
    )
      e.debits = true;
    if (inputs.includes(r.account)) e.off -= debit;
    else if (output.includes(r.account)) e.out += debit;
    else if (debit > ZERO && refunds.has(r.account)) {
      e.refund = true;
      if (taxes.has(r.account)) e.toTax = true;
    } else if (debit < ZERO && taxes.has(r.account)) e.taxed = true;
    if (r.party)
      e.parties.set(r.party, (e.parties.get(r.party) ?? ZERO) + debit);
    entries.set(r.referenceName, e);
  }
  return [...entries.values()].sort(
    (a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name)
  );
}

/** By entry, the bills it links to, and whether it links to anything else. */
async function billLinks(fyo: Fyo) {
  const links = new Map<
    string,
    { bills: string[]; entries: string[]; others: boolean }
  >();
  for (const l of (await fyo.db.getAllRaw('JournalEntryLink', {
    fields: ['parent', 'linkedType', 'linkedName'],
  })) as { parent: string; linkedType: string; linkedName: string }[]) {
    const at = links.get(l.parent) ?? { bills: [], entries: [], others: false };
    if (l.linkedType === ModelNameEnum.PurchaseInvoice)
      at.bills.push(l.linkedName);
    else at.others = true;
    if (l.linkedType === ModelNameEnum.JournalEntry)
      at.entries.push(l.linkedName);
    links.set(l.parent, at);
  }
  return links;
}

/**
 * Whose VAT an entry's links say it is about. `parties`: by a bill whose VAT no
 * return deducts, by a contractor's bill without VAT on 1331, and by an entry,
 * through what it names or links to itself. `withheld`: those by the last two,
 * so it is VAT withheld for them. `either`: the contractors whose bill has VAT
 * that a return deducts. `own`: a bill of nobody of these.
 */
async function linksSay(
  fyo: Fyo,
  entries: Entry[],
  links: Awaited<ReturnType<typeof billLinks>>,
  bills: BillLeftOut[],
  ownBills: { invoice: string }[],
  contractors: Set<string>
) {
  const theirs = new Map(bills.map((b) => [b.invoice, b.party]));
  const withVat = new Set(ownBills.map((b) => b.invoice));
  const byName = new Map(entries.map((e) => [e.name, e]));
  const linked = entries.flatMap((e) => links.get(e.name)?.bills ?? []);
  const partyOf = new Map(
    linked.length
      ? (
          (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
            fields: ['name', 'party'],
            filters: { name: ['in', [...new Set(linked)]] },
          })) as { name: string; party: string }[]
        ).map((r) => [r.name, r.party])
      : []
  );
  const read = (e: Entry, seen: Set<string>) => {
    const said = {
      bills: new Set<string>(),
      withheld: new Set<string>(),
      either: new Set<string>(),
      own: false,
    };
    const at = links.get(e.name);
    for (const b of at?.bills ?? []) {
      const party = partyOf.get(b) ?? '';
      if (theirs.has(b)) said.bills.add(theirs.get(b)!);
      else if (!contractors.has(party)) said.own = true;
      else if (withVat.has(b) || e.taxed || e.toTax) said.either.add(party);
      else said.withheld.add(party);
    }
    for (const name of at?.entries ?? []) {
      const to = byName.get(name);
      if (!to || seen.has(name)) continue;
      if (to.parties.size)
        for (const p of to.parties.keys()) said.withheld.add(p);
      else {
        const its = read(to, new Set([...seen, name]));
        for (const p of [...its.bills, ...its.withheld]) said.withheld.add(p);
      }
    }
    return said;
  };
  return (e: Entry) => {
    const { bills: of, withheld, either, own } = read(e, new Set([e.name]));
    return {
      parties: [...new Set([...of, ...withheld])],
      withheld: [...withheld],
      either: [...either],
      own,
    };
  };
}

/** The input VAT of the bills that a return deducts. */
async function ownBillsVat(fyo: Fyo, inputs: string[], theirs: Set<string>) {
  const own = new Map<string, { invoice: string; date: string; vat: Units }>();
  for (const r of (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['referenceName', 'date', 'debit', 'credit'],
    filters: {
      account: ['in', inputs],
      referenceType: ModelNameEnum.PurchaseInvoice,
      reverted: false,
    } as never,
  })) as {
    referenceName: string;
    date: unknown;
    debit: unknown;
    credit: unknown;
  }[]) {
    if (theirs.has(r.referenceName)) continue;
    const at = own.get(r.referenceName) ?? {
      invoice: r.referenceName,
      date: ledgerDateToISO(r.date) ?? '',
      vat: ZERO,
    };
    at.vat += u(r.debit) - u(r.credit);
    own.set(r.referenceName, at);
  }
  return [...own.values()];
}

/**
 * Issue 402: an entry on 1331 without a contractor's name or a link that has
 * the amount withheld for one, whichever month it is in. While the deduction
 * seems not to be booked, it may be it; once all is booked, it may be the same
 * VAT again (`twice`, by `maybeTwice`), since an entry like it can be for
 * another month. Never one that does more than put VAT on 1331: that is a
 * purchase of the company's own.
 */
export function maybeBooked(
  {
    asks,
    ahead,
    notOnlyVat,
    withLink,
  }: Pick<VatOff1331, 'asks' | 'ahead' | 'notOnlyVat' | 'withLink'>,
  /** Whose VAT this return deducts, its first day, and what isn't booked. */
  parties: Set<string>,
  from: string,
  missing: Units
): { entry: string; amount: Units; twice?: true; linked?: true }[] {
  return asks
    .filter(
      (x) =>
        x.on &&
        x.countedAs === 'contractors' &&
        x.date >= from &&
        !notOnlyVat.has(x.name) &&
        x.about.some((p) => parties.has(p)) &&
        (missing > ZERO
          ? x.amount <= missing
          : missing === ZERO && maybeTwice(x, ahead))
    )
    .map((x) => ({
      entry: x.name,
      amount: x.amount,
      ...(missing > ZERO ? {} : { twice: true as const }),
      // To something else, which can be the wrong link.
      ...(withLink.has(x.name) ? { linked: true as const } : {}),
    }));
}

/**
 * An entry on 1331 that doesn't say whose VAT it is about: asked about, with
 * what the other answer does to the figure shown. That is the VAT to pay in the
 * tax calendar, or [22] of the VAT return, which goes the other way.
 */
export function unnamedVatIssues(
  asks: UnnamedVatEntry[],
  money: (v: Units) => string,
  figure: 'toPay' | '22' = 'toPay'
) {
  const shown =
    figure === '22' ? '[22] from the books' : 'the VAT to pay shown here';
  /** Too high or low, by what the VAT to pay would be. */
  const too = (toPay: 'high' | 'low') =>
    `${shown} is too ${
      figure === 'toPay' ? toPay : toPay === 'high' ? 'low' : 'high'
    } by it`;
  const next =
    'The next such entry should name the contractor on a payable line, or link the entry that withheld the tax or the bill (the journal entry’s links). To correct this one, cancel it and draft it again that way; each step needs approval.';
  const one = (
    countedAs: UnnamedVatEntry['countedAs'],
    on?: true,
    twice?: true
  ) => {
    const mine = asks.filter(
      (x) => x.countedAs === countedAs && x.on === on && x.twice === twice
    );
    if (!mine.length) return [];
    const said = mine.map((x) => {
      const about = x.about.join(', ');
      const what = `${x.name} ${on ? 'put' : 'took'} ${money(x.amount)} ${
        on ? 'on' : 'off'
      } 1331`;
      const without = x.linked
        ? ', and its links don’t say whose VAT it was'
        : !on && countedAs === 'own'
        ? ' without saying whose VAT it was'
        : ' without naming a contractor or a bill';
      const withheld = on || x.withheld;
      return `${what}${without}. It is ${
        countedAs === 'contractors'
          ? `taken as ${
              withheld ? `the VAT withheld for ${about}` : `the VAT on ${about}`
            }, as the amount is the same.`
          : withheld
          ? `${
              on ? 'taken' : 'counted'
            } as the company’s own, though it can be VAT withheld for a foreign contractor (${about}).`
          : `counted as the company’s own, though VAT on foreign contractors’ bills that no return deducts was on 1331 too (${about}).`
      }`;
    });
    /** What it can be, where it is counted as the company's own. */
    const theirs =
      on || mine.every((x) => x.withheld)
        ? 'withheld for a contractor'
        : mine.some((x) => x.withheld)
        ? 'withheld for a contractor or on one of those bills'
        : 'on one of those bills';
    return [
      {
        code: 'CONTRACTOR_VAT_ENTRY_UNNAMED',
        entries: mine.map((x) => x.name),
        countedAs,
        ...(on ? { on } : {}),
        ...(twice ? { twice } : {}),
        amount: money(mine.reduce((n, x) => n + x.amount, ZERO)),
        message: `${said.join(' ')} ${
          twice
            ? 'But more was then on 1331 for them than had been withheld: it may be the same VAT booked twice. Look for the other entry. If both are for the same VAT, don’t draft this one again: have one of the two cancelled, normally the one without a link. The one that stays must have the amount that was withheld. Have the accountant asked before one is cancelled. If it is for VAT withheld later, it isn’t there twice: don’t book another; cancel it and draft it again with a link to the entry that withheld it. Else ask'
            : 'Ask'
        } the owner whose VAT it was. If it was ${
          countedAs === 'own'
            ? `${theirs}, ${too(on ? 'low' : 'high')}`
            : `the company’s own, ${too(on ? 'high' : 'low')}`
        }. ${next}`,
      },
    ];
  };
  return [
    ...one('contractors'),
    ...one('own'),
    ...one('contractors', true),
    ...one('contractors', true, true),
    ...one('own', true),
  ];
}
