/**
 * Issue 391: which entries took the VAT of foreign contractors' bills off 1331
 * again. No return deducts that VAT, so the tax calendar takes it off the
 * books' credit; once an entry has done so, it is taken off no more.
 *
 * Taken wrongly for a contractor's, the company's own VAT would make the
 * credit too high, and the calendar would ask for too little. So:
 * - an entry linked to a bill is about that bill;
 * - one that names a party is about that party's bills;
 * - one that says neither is a contractor's only when its amount is what is
 *   left of one bill, or of all, no bill of the company's own has that VAT,
 *   and it is no refund: nothing goes to cash, a bank, a receivable or
 *   another tax. The calendar asks about it either way (`asks`).
 *
 * An entry that puts VAT on 1331 is read in the same way: it books what was
 * withheld for the contractor it names or links to. One that says neither does
 * so only when the amount is what was withheld, by then or later.
 *
 * What is set off against 33311 in the entry isn't taken off: the return asks
 * for that VAT all the same.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { ownVatEntries } from './contractorTax';
import { above, least } from './contractorTaxPaid';
import { parseUnits, Units, ZERO } from './decimal';
import { ledgerDateToISO } from './money';
import type { BillLeftOut } from './vatContractorBills';

const u = (v: unknown): Units => parseUnits(String(v ?? 0)) ?? ZERO;

/** An entry that doesn't say whose VAT it is about, and what it counts as. */
export interface UnnamedVatEntry {
  name: string;
  date: string;
  amount: Units;
  countedAs: 'contractors' | 'own';
  /** It put VAT on 1331; else it took some off. */
  on?: true;
  /** The bills it can be about, or the contractors for one that puts it on. */
  about: string[];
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
  ahead: { date: string; amount: Units }[];
  /** The VAT withheld, booked and taken back, in the entries' order. */
  moves: WithheldMove[];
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
  /** It says of nothing whose it was. */
  opening: boolean;
  /** By party, what is debited to it. */
  parties: Map<string, Units>;
}

export async function contractorVatOff1331(
  fyo: Fyo,
  { output, inputs }: { output: string; inputs: string[] },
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
  };
  if (!bills.length && !withheldFor.size) return ans;
  // One that records a sale beside a contractor's cost withholds nothing.
  const own = await ownVatEntries(fyo, output);
  const entries = (await vatEntries(fyo, output, inputs))
    .filter((e) => e.date <= asOf)
    .map((e) => (e.out < ZERO && own.has(e.name) ? { ...e, out: ZERO } : e));
  const theirs = new Set(bills.map((b) => b.invoice));
  const links = await billLinks(fyo);
  const ownBills = await ownBillsVat(fyo, inputs, theirs);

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
  /** What an entry withheld for a contractor and put on 1331 for them. */
  const enter = (party: string, out: Units, onto: Units) => {
    add(withheld, party, out);
    const was = surplus.get(party) ?? ZERO;
    const rest = onto - use(early, party, onto);
    const now = was - out;
    add(held, party, least(above(was), out) + least(above(-now), rest));
    surplus.set(party, now + rest);
  };
  /**
   * An entry took more off for a contractor than was there beyond `held`. What
   * was withheld is not booked any more, and a return deducts it all the same.
   */
  const beyond = (party: string, amount: Units) => {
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
      ans.ahead.push({ date, amount: above(now) - above(was) });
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
  const namedBy = new Map(entries.map((e) => [e.name, [...e.parties.keys()]]));
  /** Entries that put VAT on 1331 and don't say whose. */
  const unsaid = new Set<{ name: string; date: string; amount: Units }>();
  const booked = (
    x: { name: string; date: string; amount: Units },
    party: string
  ) => {
    enter(party, ZERO, x.amount);
    ans.asks.push({ ...x, on: true, countedAs: 'contractors', about: [party] });
    unsaid.delete(x);
  };
  for (const e of entries) {
    while (waiting.length && waiting[0].date <= e.date) {
      arrive(waiting.shift()!);
    }
    const named = [...e.parties.keys()];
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
      const said = new Set([
        ...bills
          .filter((b) => linked.bills.includes(b.invoice))
          .map((b) => b.party),
        ...linked.entries.flatMap((name) => namedBy.get(name) ?? []),
      ]);
      if (said.size === 1) {
        const [party] = said;
        enter(party, ZERO, on);
        noteSurplus(party, e.date);
      } else if (!linked.bills.length && !e.taxed) {
        const x = { name: e.name, date: e.date, amount: on };
        unsaid.add(x);
        const party = [...withheldFor].find((p) => unbookedOf(p) === on);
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
        for (const x of unsaid)
          if (x.amount === unbookedOf(party)) {
            booked(x, party);
            ans.ahead.push(
              { date: x.date, amount: x.amount },
              { date: e.date, amount: -x.amount }
            );
          }
    for (const party of named) noteSurplus(party, e.date);
    const off = e.off - least(above(e.off), above(e.out));
    if (off <= ZERO) continue;

    const ofThem = linked.bills.filter((b) => theirs.has(b));
    let amount = ZERO;
    if (linked.bills.length && ofThem.length !== linked.bills.length) {
      // Bills of both, or of the company alone, which says it.
      if (!ofThem.length) continue;
    } else if (ofThem.length) {
      const rest = named.length === 1 ? notSurplus(named[0], off) : off;
      amount = takeOff(rest, (b) => ofThem.includes(b.invoice));
      const later = waiting.find((b) => ofThem.includes(b.invoice));
      if (later) add(beforeBill, later.invoice, rest - amount);
      else if (named.length === 1) beyond(named[0], rest - amount);
    } else if (named.length) {
      for (const party of named) {
        // With others on the entry, no more than its own lines say.
        const its = named.length === 1 ? off : above(e.parties.get(party)!);
        const rest = least(notSurplus(party, its), off - amount);
        const part = takeOff(rest, (b) => b.party === party);
        beyond(party, rest - part);
        amount += part;
      }
    }
    if (
      ofThem.length === linked.bills.length &&
      (ofThem.length || named.length)
    ) {
      if (amount > ZERO) ans.taken.push({ date: e.date, amount });
      for (const party of named) noteSurplus(party, e.date);
      continue;
    }

    // It doesn't say whose VAT it was.
    const left = open.filter((b) => b.vat > ZERO);
    if (e.refund || !left.length) continue;
    const all = left.reduce((n, b) => n + b.vat, ZERO);
    const one = left.find((b) => b.vat === off);
    const fits =
      !linked.bills.length &&
      !linked.others &&
      (one || off === all) &&
      !ownBills.some((b) => b.vat === off && b.date <= e.date);
    const about = fits ? (one ? [one] : left) : left;
    ans.asks.push({
      name: e.name,
      date: e.date,
      amount: off,
      countedAs: fits ? 'contractors' : 'own',
      about: about.map((b) => b.invoice),
    });
    if (fits) {
      takeOff(off, (b) => about.includes(b));
      ans.taken.push({ date: e.date, amount: off });
    }
  }
  waiting.forEach(arrive);
  for (const x of unsaid) {
    const about = new Set([
      ...[...withheldFor].filter((p) => unbookedOf(p) >= x.amount),
      ...bills.filter((b) => b.vat === x.amount).map((b) => b.party),
    ]);
    if (about.size)
      ans.asks.push({ ...x, on: true, countedAs: 'own', about: [...about] });
  }
  ans.asks.sort((a, b) => a.date.localeCompare(b.date));
  return ans;
}

/**
 * The refunds of the company's own input VAT: what entries take off 1331 into
 * cash, a bank, a receivable or another tax. Not what is set off against 33311
 * in the entry, nor an entry about a contractor. One the other way round, with
 * the same amount and account, takes an earlier one back: below zero.
 */
export async function vatRefunds(
  fyo: Fyo,
  { output, inputs }: { output: string; inputs: string[] },
  contractors: Set<string>,
  bills: BillLeftOut[]
): Promise<{ name: string; date: string; amount: Units }[]> {
  const entries = (await vatEntries(fyo, output, inputs)).filter(
    (e) => ![...e.parties.keys()].some((p) => contractors.has(p))
  );
  if (!entries.some((e) => e.refund)) return [];
  const theirs = new Set(bills.map((b) => b.invoice));
  const links = await billLinks(fyo);
  const ans: { name: string; date: string; amount: Units }[] = [];
  const open: { amount: Units; money: Set<string> }[] = [];
  for (const e of entries) {
    if (links.get(e.name)?.bills.some((b) => theirs.has(b))) continue;
    const amount = above(e.off - above(e.out));
    if (e.refund && amount > ZERO) {
      ans.push({ name: e.name, date: e.date, amount });
      open.push({ amount, money: e.money });
      continue;
    }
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
  output: string,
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
    (await read({ account: ['in', [output, ...inputs]] })).map(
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
          a.name !== output &&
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
      opening: openings.has(r.referenceName),
      parties: new Map<string, Units>(),
    };
    if (refunds.has(r.account)) e.money.add(r.account);
    if (inputs.includes(r.account)) e.off -= debit;
    else if (r.account === output) e.out += debit;
    else if (debit > ZERO && refunds.has(r.account)) e.refund = true;
    else if (debit < ZERO && taxes.has(r.account)) e.taxed = true;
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

/** The input VAT of the bills that a return deducts. */
async function ownBillsVat(fyo: Fyo, inputs: string[], theirs: Set<string>) {
  const own = new Map<string, { date: string; vat: Units }>();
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
      date: ledgerDateToISO(r.date) ?? '',
      vat: ZERO,
    };
    at.vat += u(r.debit) - u(r.credit);
    own.set(r.referenceName, at);
  }
  return [...own.values()];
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
    'The next such entry should name the contractor on a payable line or link the bill (the journal entry’s links). To correct this one, cancel it and draft it again that way; each step needs approval.';
  const one = (countedAs: UnnamedVatEntry['countedAs'], on?: true) => {
    const mine = asks.filter((x) => x.countedAs === countedAs && x.on === on);
    if (!mine.length) return [];
    const said = mine.map((x) =>
      on
        ? `${x.name} put ${money(
            x.amount
          )} on 1331 without naming a contractor or a bill. It is taken as ${
            countedAs === 'contractors'
              ? `the VAT withheld for ${x.about.join(
                  ', '
                )}, as the amount is the same.`
              : `the company’s own, though it can be VAT withheld for a foreign contractor (${x.about.join(
                  ', '
                )}).`
          }`
        : countedAs === 'contractors'
        ? `${x.name} took ${money(
            x.amount
          )} off 1331 without naming a contractor or a bill. It is taken as the VAT on ${x.about.join(
            ', '
          )}, as the amount is the same.`
        : `${x.name} took ${money(
            x.amount
          )} off 1331 without saying whose VAT it was. It is counted as the company’s own, though VAT on foreign contractors’ bills that no return deducts was on 1331 too (${x.about.join(
            ', '
          )}).`
    );
    return [
      {
        code: 'CONTRACTOR_VAT_ENTRY_UNNAMED',
        entries: mine.map((x) => x.name),
        countedAs,
        ...(on ? { on } : {}),
        amount: money(mine.reduce((n, x) => n + x.amount, ZERO)),
        message: `${said.join(' ')} Ask the owner whose VAT it was. If it was ${
          countedAs === 'own'
            ? on
              ? `withheld for a contractor, ${too('low')}`
              : `on one of those bills, ${too('high')}`
            : `the company’s own, ${too(on ? 'high' : 'low')}`
        }. ${next}`,
      },
    ];
  };
  return [
    ...one('contractors'),
    ...one('own'),
    ...one('contractors', true),
    ...one('own', true),
  ];
}
