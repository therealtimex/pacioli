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
 * What is set off against 33311 in the entry isn't taken off: the return asks
 * for that VAT all the same.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { above, least } from './contractorTaxPaid';
import { parseUnits, Units, ZERO } from './decimal';
import { ledgerDateToISO } from './money';
import type { BillLeftOut } from './vatContractorBills';

const u = (v: unknown): Units => parseUnits(String(v ?? 0)) ?? ZERO;

/** An entry that doesn't say whose VAT it took off, and what it counts as. */
export interface UnnamedVatEntry {
  name: string;
  date: string;
  amount: Units;
  countedAs: 'contractors' | 'own';
  /** The bills it can be about. */
  bills: string[];
}

export interface VatOff1331 {
  taken: { date: string; amount: Units }[];
  asks: UnnamedVatEntry[];
  /**
   * What is on 1331 for a contractor beyond the VAT withheld, by the days it
   * changes: no return deducts it before it is withheld.
   */
  ahead: { date: string; amount: Units }[];
}

interface Entry {
  name: string;
  date: string;
  /** Off 1331; below zero: put on it. */
  off: Units;
  /** Off 33311. */
  out: Units;
  refund: boolean;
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
  withheldFor: Set<string>
): Promise<VatOff1331> {
  const ans: VatOff1331 = { taken: [], asks: [], ahead: [] };
  if (!bills.length && !withheldFor.size) return ans;
  const entries = (await vatEntries(fyo, output, inputs)).filter(
    (e) => e.date <= asOf
  );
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

  let aheadWas = ZERO;
  const noteSurplus = (date: string) => {
    let now = ZERO;
    for (const [party, v] of surplus)
      if (withheldFor.has(party)) now += above(v);
    if (now !== aheadWas) ans.ahead.push({ date, amount: now - aheadWas });
    aheadWas = now;
  };
  for (const e of entries) {
    while (waiting.length && waiting[0].date <= e.date) {
      const { invoice, party, vat, returnOf } = waiting.shift()!;
      if (vat > ZERO) open.push({ invoice, party, vat });
      else takeOff(-vat, (b) => b.invoice === returnOf);
    }
    const named = [...e.parties.keys()];
    if (named.length === 1 && !e.opening)
      surplus.set(
        named[0],
        (surplus.get(named[0]) ?? ZERO) +
          above(-e.off) -
          above(-e.out) +
          least(above(e.out), above(-e.parties.get(named[0])!))
      );
    noteSurplus(e.date);
    const off = e.off - least(above(e.off), above(e.out));
    if (off <= ZERO) continue;

    const linked = links.get(e.name) ?? { bills: [], others: false };
    const ofThem = linked.bills.filter((b) => theirs.has(b));
    let amount = ZERO;
    if (linked.bills.length && ofThem.length !== linked.bills.length) {
      // Bills of both, or of the company alone, which says it.
      if (!ofThem.length) continue;
    } else if (ofThem.length) {
      const rest = named.length === 1 ? notSurplus(named[0], off) : off;
      amount = takeOff(rest, (b) => ofThem.includes(b.invoice));
    } else if (named.length) {
      for (const party of named) {
        // With others on the entry, no more than its own lines say.
        const its = named.length === 1 ? off : above(e.parties.get(party)!);
        amount += takeOff(
          least(notSurplus(party, its), off - amount),
          (b) => b.party === party
        );
      }
    }
    if (
      ofThem.length === linked.bills.length &&
      (ofThem.length || named.length)
    ) {
      if (amount > ZERO) ans.taken.push({ date: e.date, amount });
      noteSurplus(e.date);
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
      bills: about.map((b) => b.invoice),
    });
    if (fits) {
      takeOff(off, (b) => about.includes(b));
      ans.taken.push({ date: e.date, amount: off });
    }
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
  const entries = new Map<string, Entry>();
  for (const r of await read({ referenceName: ['in', [...names]] })) {
    const debit = u(r.debit) - u(r.credit);
    const e = entries.get(r.referenceName) ?? {
      name: r.referenceName,
      date: ledgerDateToISO(r.date) ?? '',
      off: ZERO,
      out: ZERO,
      refund: false,
      opening: openings.has(r.referenceName),
      parties: new Map<string, Units>(),
    };
    if (inputs.includes(r.account)) e.off -= debit;
    else if (r.account === output) e.out += debit;
    else if (debit > ZERO && refunds.has(r.account)) e.refund = true;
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
  const links = new Map<string, { bills: string[]; others: boolean }>();
  for (const l of (await fyo.db.getAllRaw('JournalEntryLink', {
    fields: ['parent', 'linkedType', 'linkedName'],
  })) as { parent: string; linkedType: string; linkedName: string }[]) {
    const at = links.get(l.parent) ?? { bills: [], others: false };
    if (l.linkedType === ModelNameEnum.PurchaseInvoice)
      at.bills.push(l.linkedName);
    else at.others = true;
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
