/**
 * Foreign contractors' VAT on 33311 (issue 390): whose documents hold it, and
 * how much of it is still open before a day. It isn't the company's own, so
 * neither [22] from the books nor the tax calendar's own VAT counts it. The
 * return and the calendar both read it here, so that they can't disagree.
 */
import type { Fyo } from 'fyo';
import type { HeldTaxRow } from 'models/baseModels/Invoice/heldTaxRows';
import { FilingStretch, filingPeriods } from 'models/taxFilingChoices';
import { ModelNameEnum } from 'models/types';
import { PartyMove, WithheldVat, withheldPaid } from './contractorTaxDays';
import { TaxParts, above, least, taxParts } from './contractorTaxPaid';
import { parseUnits, Units, ZERO } from './decimal';
import { ledgerDateToISO } from './money';

const u = (v: unknown): Units => parseUnits(String(v ?? 0)) ?? ZERO;
const keyOf = (schemaName: string, name: string) =>
  `${schemaName}\u0000${name}`;

export interface Contractors {
  /** Whoever was one at any time: a mark taken off changes no past figure. */
  parties: Set<string>;
  /**
   * Of them, those for whom no VAT is withheld (`notSubject`), by today's
   * terms: a change of them also moves their earlier bills.
   */
  noVat: Set<string>;
}

/**
 * `theirs`: with the contractor on a payable line, or a journal entry with a
 * link to such a document (item 10), as paying the tax names no supplier.
 * `ownBill`: a bill of a contractor for whom no VAT is withheld, and what is
 * linked to nothing but such bills. The VAT on it is what the company owes
 * itself, as on any other supplier's bill (finance-architect, 2026-12-25).
 */
export type ContractorDocument = 'theirs' | 'ownBill' | null;

/**
 * The journal entries whose 33311 is the company's own, whoever is on their
 * payable lines. The direction decides, so that [22] can only be too low by it:
 * - credited: the opening entry, as it says of nothing whose it was, and one
 *   that records a sale;
 * - debited: only one that takes a sale back. Any other can have taken off
 *   what was withheld, also an opening entry (finance-architect, 2026-12-25).
 */
export async function ownVatEntries(
  fyo: Fyo,
  output: string[]
): Promise<Set<string>> {
  const accounts = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'accountType', 'accountNumber', 'parentAccount'],
  })) as {
    name: string;
    accountType?: string | null;
    accountNumber?: string | null;
    parentAccount?: string | null;
  }[];
  const receivable = new Set(
    accounts.filter((a) => a.accountType === 'Receivable').map((a) => a.name)
  );
  // Revenue, also before it is earned, what is taken off it, other income.
  const sales = new Set<string>();
  const of = (name: string) => accounts.filter((a) => a.parentAccount === name);
  const under = accounts.filter((a) =>
    /^(511|521|711|3387)/.test(a.accountNumber ?? '')
  );
  for (const { name } of under) {
    if (!sales.has(name)) under.push(...of(name));
    sales.add(name);
  }
  const opening = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
        fields: ['name'],
        filters: { entryType: 'Opening Entry' },
      })) as { name: string }[]
    ).map((r) => r.name)
  );
  const vat = new Map<string, Units>();
  const sold = new Set<string>();
  const takenBack = new Set<string>();
  for (const r of (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit', 'referenceName'],
    filters: {
      account: ['in', [...output, ...receivable, ...sales]],
      referenceType: ModelNameEnum.JournalEntry,
      reverted: false,
    } as never,
  })) as {
    account: string;
    debit: unknown;
    credit: unknown;
    referenceName: string;
  }[]) {
    const { account, referenceName: name } = r;
    const debit = u(r.debit) - u(r.credit);
    if (output.includes(account))
      vat.set(name, (vat.get(name) ?? ZERO) - debit);
    // A receivable credited can be set off against what a contractor is owed.
    else if (sales.has(account) || debit > ZERO) sold.add(name);
    if (sales.has(account) && debit > ZERO) takenBack.add(name);
  }
  return new Set(
    [...vat]
      .filter(([name, credited]) =>
        credited > ZERO
          ? opening.has(name) || sold.has(name)
          : takenBack.has(name)
      )
      .map(([name]) => name)
  );
}

/** One request's reader; each table is read once, for all documents. */
export function contractorDocuments(
  fyo: Fyo,
  { parties, noVat }: Contractors,
  output: string[]
) {
  let found: Promise<Map<string, ContractorDocument>> | null = null;
  let own: Promise<Set<string>> | null = null;
  /** Issue 226: whose VAT it is, and what it gives them (credit less debit). */
  const theirParties = new Map<string, Set<string>>();
  const given = new Map<string, Units>();
  const links = new Map<string, string[]>();
  const partiesOfKey = (key: string) => {
    const its = theirParties.get(key) ?? new Set<string>();
    theirParties.set(key, its);
    return its;
  };
  const isOwn = async (doc: { schemaName: string; name: string }) =>
    doc.schemaName === ModelNameEnum.JournalEntry &&
    (await (own ??= ownVatEntries(fyo, output))).has(doc.name);
  const read = async () => {
    const kinds = new Map<string, ContractorDocument>();
    if (!parties.size) return kinds;
    const payables = new Set(
      (
        (await fyo.db.getAllRaw(ModelNameEnum.Account, {
          fields: ['name'],
          filters: { accountType: 'Payable' } as never,
        })) as { name: string }[]
      ).map((a) => a.name)
    );
    for (const r of (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: [
        'account',
        'party',
        'referenceType',
        'referenceName',
        'debit',
        'credit',
      ],
      filters: { party: ['in', [...parties]], reverted: false },
    })) as {
      account: string;
      party: string;
      debit: unknown;
      credit: unknown;
      referenceType: string;
      referenceName: string;
    }[]) {
      if (!payables.has(r.account)) continue;
      const key = keyOf(r.referenceType, r.referenceName);
      if (await isOwn({ schemaName: r.referenceType, name: r.referenceName }))
        continue;
      partiesOfKey(key).add(r.party);
      given.set(key, (given.get(key) ?? ZERO) + u(r.credit) - u(r.debit));
      const ownBill =
        r.referenceType === ModelNameEnum.PurchaseInvoice && noVat.has(r.party);
      if (kinds.get(key) !== 'theirs')
        kinds.set(key, ownBill ? 'ownBill' : 'theirs');
    }
    if (!kinds.size) return kinds;
    // One step only: a link to an entry that itself has but a link is none.
    const linked = new Map<string, ContractorDocument>();
    for (const l of (await fyo.db.getAllRaw('JournalEntryLink', {
      fields: ['parent', 'linkedType', 'linkedName'],
    })) as { parent: string; linkedType: string; linkedName: string }[]) {
      const kind = kinds.get(keyOf(l.linkedType, l.linkedName));
      const key = keyOf(ModelNameEnum.JournalEntry, l.parent);
      if (kind) links.set(key, [...(links.get(key) ?? []), l.linkedName]);
      if (kind && !kinds.has(key) && linked.get(key) !== 'theirs')
        linked.set(key, kind);
      if (kind && !kinds.has(key))
        theirParties
          .get(keyOf(l.linkedType, l.linkedName))
          ?.forEach((p) => partiesOfKey(key).add(p));
    }
    for (const [key, kind] of linked) kinds.set(key, kind);
    return kinds;
  };
  return {
    of: async (doc: { schemaName: string; name: string }) =>
      (await (found ??= read())).get(keyOf(doc.schemaName, doc.name)) ?? null,
    isOwn,
    /** After `of`: the contractors on it, or on what it is linked to. */
    partiesOf: (doc: { schemaName: string; name: string }) =>
      [...(theirParties.get(keyOf(doc.schemaName, doc.name)) ?? [])].sort(),
    /** After `of`: the names of their documents that it is linked to. */
    linksOf: (doc: { schemaName: string; name: string }) =>
      links.get(keyOf(doc.schemaName, doc.name)) ?? [],
    /** After `of`: whether it adds to what a contractor is owed. */
    givesBack: (doc: { schemaName: string; name: string }) =>
      (given.get(keyOf(doc.schemaName, doc.name)) ?? ZERO) > ZERO,
  };
}

/**
 * The first day of the filing period of a date. Months before the first saved
 * stretch go by its kind, so the return and the calendar split them alike;
 * by `kind` when nothing is saved.
 */
export function filingPeriodStart(
  stretches: FilingStretch[],
  kind: 'month' | 'quarter'
): (date: string) => string {
  const known = new Map<string, string>();
  const [first] = [...stretches].sort((a, b) => a.from.localeCompare(b.from));
  const monthly = first ? first.months === 1 : kind === 'month';
  return (date) => {
    const month = date.slice(0, 7);
    let start = known.get(month);
    if (start === undefined) {
      const saved = filingPeriods(stretches, month, month)[0]?.from;
      const quarter = Math.floor((Number(month.slice(5)) - 1) / 3) * 3 + 1;
      start = `${
        saved ??
        (monthly
          ? month
          : `${month.slice(0, 4)}-${String(quarter).padStart(2, '0')}`)
      }-01`;
      known.set(month, start);
    }
    return start;
  };
}

/** A document's output and input VAT. */
interface LedgerVat {
  schemaName: string;
  name: string;
  date: string;
  out: Units;
  in: Units;
}

export interface ContractorVat {
  /** Still open before a day; below zero when more was paid than withheld. */
  before: (day: string) => Units;
  /** What was withheld before a day, paid or not. */
  withheldBefore: (day: string) => Units;
  /** On 33311 from the bills with no VAT withheld, and not paid yet. */
  ownBillsBefore: (day: string) => Units;
  /**
   * 1331 less the company's own part of 33311 before a day, as if none of its
   * payments had been made: what they were for needn't be asked, and so
   * neither how `parts` shares them.
   */
  withoutPayments: (day: string) => Units;
  /**
   * Issue 435: before a day, a journal entry put tax on the account that is
   * on no list, such as what was owed from before the books.
   */
  entriesOwe: (day: string) => boolean;
  /** The entries that don't count as they are named, up to the last day. */
  parts: TaxParts;
  /** The books have VAT of theirs, also after the last day that is read. */
  any: boolean;
  /** Issue 226: what was withheld, with the days on which it was paid. */
  withheld: () => WithheldVat[];
}

/**
 * Reads all of 33311 and 1331 since the books began, once a request.
 *
 * A later withholding can take an earlier entry that names nobody: the tax was
 * paid before the voucher. So read up to today and ask `before(day)`; with
 * less read, that entry looks like own VAT paid too much, and [22] is too high.
 */
export async function contractorVat(
  fyo: Fyo,
  accounts: { output: string[]; inputs: string[]; held: HeldTaxRow[] },
  documents: ReturnType<typeof contractorDocuments>,
  periodStart: (date: string) => string,
  /** The first day that isn't read any more. */
  until: string,
  /**
   * The input VAT of contractors' bills that no return deducts, by bill, up to
   * a day. It is the invoices' own, not read from 1331.
   */
  leftOut: (day: string) => Promise<{ date: string; vat: Units }[]>,
  /** Issue 427: VAT known to be on no filed return: nothing was paid for it. */
  notFiled: { to: string; vat: Units }[] = []
): Promise<ContractorVat> {
  const { output, inputs, held } = accounts;
  const isInput = new Set(inputs);
  const docs = new Map<string, LedgerVat>();
  for (const r of (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: [
      'account',
      'debit',
      'credit',
      'referenceType',
      'referenceName',
      'date',
    ],
    filters: {
      account: ['in', [...output, ...inputs]],
      reverted: false,
    } as never,
  })) as {
    account: string;
    debit: unknown;
    credit: unknown;
    referenceType: string;
    referenceName: string;
    date: unknown;
  }[]) {
    const date = ledgerDateToISO(r.date) ?? '';
    const key = keyOf(r.referenceType, r.referenceName);
    const doc = docs.get(key) ?? {
      schemaName: r.referenceType,
      name: r.referenceName,
      date,
      out: ZERO,
      in: ZERO,
    };
    const credit = u(r.credit) - u(r.debit);
    if (isInput.has(r.account)) doc.in -= credit;
    else doc.out += credit;
    docs.set(key, doc);
  }

  const theirs: { date: string; amount: Units }[] = [];
  const ownBills: { date: string; amount: Units }[] = [];
  const moves: PartyMove[] = held
    .filter((r) => r.date < until)
    .map((r) => ({
      ...{ date: r.date, kind: 'own', amount: -u(r.amount), parties: [] },
    }));
  for (const { to: date, vat } of notFiled)
    if (date < until)
      moves.push({ date, kind: 'own', amount: -vat, parties: [] });
  let releases: Set<string> | null = null;
  let any = false;
  const read: { doc: LedgerVat; kind: ContractorDocument }[] = [];
  for (const doc of docs.values()) {
    const kind = await documents.of(doc);
    if (kind === 'theirs' && doc.out !== ZERO) any = true;
    if (doc.date < until) read.push({ doc, kind });
  }
  const byDate = (a: { date: string }, b: { date: string }) =>
    a.date.localeCompare(b.date);
  read.sort((a, b) => byDate(a.doc, b.doc));
  const unpaid = [
    ...held.map((r) => ({ date: r.date, amount: u(r.amount) })),
    ...read.map(({ doc, kind }) => ({
      date: doc.date,
      amount: doc.in - (kind === 'theirs' ? ZERO : doc.out),
    })),
  ];
  // It lowers no VAT that is due, by the return: so it isn't own input VAT.
  const left = any
    ? (await leftOut(until)).filter((b) => b.date < until).sort(byDate)
    : [];
  for (const b of left)
    moves.push({ date: b.date, kind: 'own', amount: b.vat, parties: [] });
  /** Still on 1331 of that, and of the company's own input VAT. */
  let notDeducted = ZERO;
  let deducted = ZERO;
  for (const { doc, kind } of read) {
    const { name, date } = doc;
    while (left.length && left[0].date <= date) {
      const { vat } = left.shift()!;
      notDeducted += vat;
      deducted -= vat;
    }
    let own = doc.out - doc.in;
    if (kind === 'theirs' && doc.out !== ZERO) {
      own = -doc.in;
      theirs.push({ date, amount: doc.out });
      const about = {
        ...{ date, name, parties: documents.partiesOf(doc) },
        links: documents.linksOf(doc),
      };
      moves.push(
        // A debit note of their bill takes a withholding back: no payment.
        doc.out > ZERO || doc.schemaName === ModelNameEnum.PurchaseInvoice
          ? { ...about, kind: 'withheld', amount: doc.out }
          : {
              ...about,
              kind: 'named',
              amount: -doc.out,
              isTakenBack: documents.givesBack(doc),
            }
      );
    }
    if (doc.schemaName === 'JournalEntry' && doc.in < ZERO) {
      // What takes it off 1331 again makes no VAT due either. Set off against
      // 33311, it is what is left once the VAT that returns deduct is used up.
      const setOff = least(-doc.in, above(-doc.out));
      const undone = least(above(notDeducted), -doc.in - setOff);
      const used = least(
        above(notDeducted) - undone,
        above(setOff - above(deducted))
      );
      own -= undone;
      if (used > ZERO)
        moves.push({ date, kind: 'settled', amount: used, parties: [] });
      notDeducted -= undone + used;
      deducted += doc.in + undone + used;
    } else deducted += doc.in;
    if (kind === 'ownBill') ownBills.push({ date, amount: doc.out });
    if (
      !kind &&
      doc.out < ZERO &&
      doc.schemaName === 'JournalEntry' &&
      !(await documents.isOwn(doc))
    ) {
      releases ??= new Set(
        (
          (await fyo.db.getAllRaw('JournalEntryAccount', {
            fields: ['parent', 'heldTaxOf'],
            filters: { account: ['in', output] },
          })) as { parent: string; heldTaxOf?: string | null }[]
        )
          .filter((r) => r.heldTaxOf)
          .map((r) => r.parent)
      );
      // Whatever it credits, as the tax isn't always paid from the bank; but
      // not what it sets off on 1331 or 1332, nor held VAT being released.
      const offset = doc.in < ZERO ? -doc.in : ZERO;
      const amount = -doc.out - offset;
      if (amount > ZERO && !releases.has(name)) {
        own += amount;
        moves.push({ date, name, kind: 'unnamed', amount, parties: [] });
        unpaid.push({ date, amount: -amount });
      }
    }
    if (own !== ZERO)
      moves.push({ date, kind: 'own', amount: own, parties: [] });
  }
  const parts = theirs.length
    ? taxParts(moves, periodStart)
    : { theirs: [], own: [], paidTwice: () => ZERO };
  const sum = (rows: { date: string; amount: Units }[], day: string) =>
    rows.reduce((n, r) => (r.date < day ? n + r.amount : n), ZERO);
  return {
    before: (day) =>
      sum(theirs, day) + sum(parts.own, day) - sum(parts.theirs, day),
    withheldBefore: (day) => sum(theirs, day),
    ownBillsBefore: (day) => sum(ownBills, day),
    withoutPayments: (day) => sum(unpaid, day),
    entriesOwe: (day) => {
      const owed = new Map<string, Units>();
      const add = (key: string, n: Units) =>
        owed.set(key, (owed.get(key) ?? ZERO) + n);
      for (const { doc, kind } of read)
        if (doc.date < day && doc.schemaName === 'JournalEntry')
          if (kind !== 'theirs') add(keyOf(doc.schemaName, doc.name), doc.out);
      // What it moves from where a sale's VAT waited is the sale's.
      for (const r of held)
        if (r.date < day) add(keyOf(r.schemaName, r.name), -u(r.amount));
      return [...owed.values()].some((n) => n > ZERO);
    },
    parts,
    any,
    withheld: () => withheldPaid(moves, parts),
  };
}
