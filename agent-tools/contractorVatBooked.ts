/**
 * Issue 402: the deduction of a foreign contractor's VAT, by its own entry
 * (Dr 1331 / Cr the account that holds the VAT as a cost). Its links say what it
 * is for: the entry that withheld the VAT, or the bill which that entry paid.
 * The return's FCT_VAT_NOT_ON_1331 counts it, so that nobody books the deduction
 * a second time. One that names the contractor on a payable line too is counted
 * here and not there (`byLink`), so once.
 *
 * - By what it puts on 1331 (and 1332) alone, and whenever it is dated.
 * - Never when it credits 33311: that owes the VAT a second time. Nor when it
 *   has money, another tax account or another party on it: then its VAT can be
 *   that of a fee, an import or a bill. Those are named, not counted.
 * - Links are followed through withholdings, the bills they paid and entries
 *   that count, and through nothing else (core-dev, 2026-12-26). So it is the
 *   same whichever month asks.
 * - What it books goes to the VAT withheld that it names, the oldest open
 *   first. More than that stays with the last of them, so it shows.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { ownVatEntries } from './contractorTax';
import { least } from './contractorTaxPaid';
import { parseUnits, Units, ZERO } from './decimal';
import { ledgerDateToISO } from './money';
import { inDayOrder } from './tools/taxLedger';

const u = (v: unknown): Units => parseUnits(String(v ?? 0)) ?? ZERO;
const { JournalEntry: JOURNAL, PurchaseInvoice: BILL } = ModelNameEnum;

interface Entry {
  name: string;
  date: string;
  /** Debit less credit on 1331 and 1332; credit less debit on 33311. */
  on: Units;
  out: Units;
  /** Whether it withholds VAT for a contractor, books a deduction, or not. */
  kind: 'withheld' | 'deduction' | 'against33311' | 'notCounted' | null;
}

export interface BookedApart {
  /** Withheld by the entries asked about, in the books' currency. */
  withheld: Units;
  /** Of it, on 1331 by entries of their own; more when booked twice. */
  booked: Units;
  /** Those entries. */
  entries: string[];
  /** Linked in the same way, against 33311: not counted. */
  against33311: string[];
  /** Linked too, with money, another tax or another party: not counted. */
  notCounted: string[];
  /** Every deduction counted by its links, whichever month it is for. */
  byLink: Set<string>;
}

export async function contractorVatBooked(
  fyo: Fyo,
  { output, inputs }: { output: string[]; inputs: string[] },
  /** Whoever VAT is withheld for. */
  contractors: Set<string>,
  /** The entries that withheld VAT in the period, and count by themselves. */
  names: string[],
  /** Others of the period that name a contractor and are on 1331. */
  others: string[] = []
): Promise<BookedApart> {
  const ans: BookedApart = {
    withheld: ZERO,
    booked: ZERO,
    entries: [],
    against33311: [],
    notCounted: [],
    byLink: new Set(),
  };
  if (!names.length) return ans;
  const links = (await fyo.db.getAllRaw('JournalEntryLink', {
    fields: ['parent', 'linkedType', 'linkedName'],
  })) as { parent: string; linkedType: string; linkedName: string }[];
  const accountsOf = async (types: string[]) =>
    new Set(
      (
        (await fyo.db.getAllRaw(ModelNameEnum.Account, {
          fields: ['name'],
          filters: { accountType: ['in', types] } as never,
        })) as { name: string }[]
      ).map((a) => a.name)
    );
  // The accounts that no line of a deduction is on, but for 1331 and 1332.
  const apart = await accountsOf(['Bank', 'Cash', 'Tax']);
  inputs.forEach((a) => apart.delete(a));
  const payable = await accountsOf(['Payable']);
  const ownVat = await ownVatEntries(fyo, output);

  const read = new Map<string, Entry>();
  const load = async (wanted: string[]) => {
    const more = [...new Set(wanted)].filter((n) => !read.has(n));
    if (!more.length) return;
    const mixed = new Set<string>();
    const theirs = new Set<string>();
    for (const name of more)
      read.set(name, { name, date: '', on: ZERO, out: ZERO, kind: null });
    for (const r of (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'party', 'date', 'debit', 'credit', 'referenceName'],
      filters: {
        referenceType: JOURNAL,
        referenceName: ['in', more],
        reverted: false,
      } as never,
    })) as {
      account: string;
      party?: string | null;
      date: string;
      debit: string;
      credit: string;
      referenceName: string;
    }[]) {
      const e = read.get(r.referenceName)!;
      e.date = ledgerDateToISO(r.date) ?? '';
      const net = u(r.debit) - u(r.credit);
      if (inputs.includes(r.account)) e.on += net;
      if (output.includes(r.account)) e.out -= net;
      if (apart.has(r.account)) mixed.add(e.name);
      // On a payable line, nobody named is a party left out, not a cost.
      if (!r.party) {
        if (payable.has(r.account)) mixed.add(e.name);
      } else if (payable.has(r.account) && contractors.has(r.party))
        theirs.add(e.name);
      else mixed.add(e.name);
    }
    for (const name of more) {
      const e = read.get(name)!;
      // Those of the period are the return's own reading.
      if (
        names.includes(name) ||
        (e.out > ZERO && theirs.has(name) && !ownVat.has(name))
      )
        e.kind = 'withheld';
      else if (e.on > ZERO && e.out > ZERO) e.kind = 'against33311';
      else if (e.on !== ZERO && !mixed.has(name)) e.kind = 'deduction';
      else if (e.on > ZERO) e.kind = 'notCounted';
    }
  };

  // The bills paid by an entry, and the entries that paid a bill.
  const billRows = async (filters: Record<string, unknown>) =>
    (await fyo.db.getAllRaw('JournalEntryAccount', {
      fields: ['parent', 'referenceName'],
      filters: { referenceType: BILL, ...filters } as never,
    })) as { parent: string; referenceName: string }[];
  const paidBy = new Map<string, Set<string>>();
  const billsRead = new Set<string>();
  /** Links are followed through these alone. */
  const leadsOn = (name: string) => {
    const kind = read.get(name)?.kind;
    return kind === 'withheld' || kind === 'deduction';
  };

  await load([...names, ...others]);
  for (let size = -1; size !== read.size + paidBy.size; ) {
    size = read.size + paidBy.size;
    const payers = [...read.values()]
      .filter((e) => e.kind === 'withheld' && !billsRead.has(e.name))
      .map((e) => e.name);
    payers.forEach((n) => billsRead.add(n));
    const bills = new Set(
      payers.length
        ? (await billRows({ parent: ['in', payers] })).map(
            (r) => r.referenceName
          )
        : []
    );
    const more: string[] = [];
    for (const l of links) {
      const journal = l.linkedType === JOURNAL;
      if (!journal && l.linkedType !== BILL) continue;
      if (read.get(l.parent)?.kind === 'deduction')
        journal ? more.push(l.linkedName) : bills.add(l.linkedName);
      if (journal ? leadsOn(l.linkedName) : paidBy.has(l.linkedName))
        more.push(l.parent);
    }
    const unread = [...bills].filter((b) => !paidBy.has(b));
    unread.forEach((b) => paidBy.set(b, new Set()));
    if (unread.length)
      for (const r of await billRows({ referenceName: ['in', unread] })) {
        paidBy.get(r.referenceName)!.add(r.parent);
        more.push(r.parent);
      }
    await load(more);
  }

  // What each of them is about, also through a deduction that it names, such as
  // when it takes that one back. A withholding is about itself alone, whatever
  // it names: so what names only it isn't about last month's.
  const about = new Map<string, Set<string>>();
  for (const e of read.values())
    if (e.kind)
      about.set(e.name, new Set(e.kind === 'withheld' ? [e.name] : []));
  for (let more = true; more; ) {
    more = false;
    for (const l of links) {
      const mine = about.get(l.parent);
      if (!mine || read.get(l.parent)?.kind === 'withheld') continue;
      const before = mine.size;
      const to =
        l.linkedType === JOURNAL
          ? leadsOn(l.linkedName)
            ? [...about.get(l.linkedName)!]
            : []
          : l.linkedType === BILL
          ? [...(paidBy.get(l.linkedName) ?? [])]
          : [];
      for (const n of to) mine.add(n);
      more ||= mine.size > before;
    }
  }

  const inOrder = [...read.values()].filter((e) => e.kind).sort(inDayOrder);
  const lots = inOrder
    .filter((e) => e.kind === 'withheld')
    .map(({ name, out, on }) => ({
      name,
      withheld: out,
      // Its own line on 1331 is counted by the return itself.
      itself: on > ZERO ? on : ZERO,
      booked: on > ZERO ? on : ZERO,
    }));
  for (const e of inOrder) {
    const mine = lots.filter((x) => about.get(e.name)!.has(x.name));
    if (e.kind === 'withheld' || !mine.length) continue;
    const here = mine.some((x) => names.includes(x.name));
    if (e.kind !== 'deduction') {
      if (here && e.kind) ans[e.kind].push(e.name);
      continue;
    }
    ans.byLink.add(e.name);
    if (here) ans.entries.push(e.name);
    let rest = e.on;
    for (const x of mine) {
      const open = x.withheld - x.booked;
      if (rest <= ZERO || open <= ZERO) continue;
      const part = least(open, rest);
      x.booked += part;
      rest -= part;
    }
    for (const x of [...mine].reverse()) {
      if (rest >= ZERO || x.booked <= ZERO) continue;
      const part = least(x.booked, -rest);
      x.booked -= part;
      rest += part;
    }
    mine[mine.length - 1].booked += rest;
  }
  for (const x of lots)
    if (names.includes(x.name)) {
      ans.withheld += x.withheld;
      ans.booked += x.booked - x.itself;
    }
  return ans;
}
