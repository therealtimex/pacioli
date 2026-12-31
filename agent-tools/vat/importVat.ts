/**
 * VAT on imports, paid at customs (Vietnam, issue 403): an entry debits 1331
 * or 1332 and credits 33312. No bill has it, so Pacioli's VAT return leaves it
 * out. Read here once, for the return, the tax calendar and the note on a
 * draft, so that they name the same entries and amounts.
 *
 * It can be deducted with the slip that shows it was paid (Law 48/2024, Art.
 * 14(2)(a)), so its month is the later one of the entry and the payment:
 *
 * - **booked:** what an entry puts on 133 against 33312, or takes back.
 * - **deducted from:** the day on which that part of 33312 is paid, first in,
 *   first paid. An entry or a payment pays it, also against a forwarder; a
 *   bill whose tax template puts it on the supplier's debt doesn't.
 * - Money back from customs reopens the part that was paid last, and an entry
 *   that takes VAT back takes what isn't paid yet first, the newest first.
 *
 * Of an import with a customs declaration nothing is read here: its papers say
 * which entry booked it and which one paid it (customsRecords.ts).
 *
 * 33312 below the VAT that goes into a cost, and that of a bill whose template
 * cancels it out, stands in the same line to be paid, and is counted nowhere.
 */
import type { Fyo } from 'fyo';
import { AccountTypeEnum } from 'models/baseModels/Account/types';
import { companyCurrency } from 'models/baseModels/JournalEntry/foreignCurrency';
import { importVatEffectOf } from 'models/baseModels/Tax/importVat';
import {
  accountSideOf,
  IMPORT_VAT_ACCOUNT,
  isUnderCode,
} from 'models/baseModels/Tax/taxSide';
import { ModelNameEnum } from 'models/types';
import { above, least } from '../contractorTaxPaid';
import { parseUnits, Units, ZERO } from '../decimal';
import { dateToISO, ledgerDateToISO } from '../money';
import {
  bookedOf,
  customsDeclarations,
  declaredIn,
  EntryVat,
} from './customsRecords';

const u = (v: unknown): Units => parseUnits(v ?? 0) ?? ZERO;

/** What one entry's lines do with the VAT on imports. */
export interface ImportVatLines {
  /** Put on 133 against 33312; below zero, taken back. */
  booked: Units;
  /** Off 33312 for anything else: a payment. */
  paid: Units;
  /** Onto 33312 for anything else: owed for a cost, or money back. */
  owed: Units;
}

/**
 * The lines themselves, not the ledger's: that adds up an entry's lines on one
 * account, and one that books and pays at once would leave nothing on 33312.
 */
export function importVatLines(
  lines: { onInput: boolean; onImports: boolean; debit: Units; credit: Units }[]
): ImportVatLines {
  let input = ZERO;
  let debit = ZERO;
  let credit = ZERO;
  for (const l of lines)
    if (l.onInput) input += l.debit - l.credit;
    else if (l.onImports) {
      debit += l.debit;
      credit += l.credit;
    }
  const booked = input > ZERO ? least(input, credit) : -least(-input, debit);
  return {
    booked,
    paid: debit - above(-booked),
    owed: credit - above(booked),
  };
}

export interface ImportVatPart {
  /** The entry that booked it. */
  entry: string;
  date: string;
  amount: Units;
}

export interface ImportVat {
  /** By the entry's day, on the accounts. */
  booked: ImportVatPart[];
  /** By the day from which it can be deducted; below zero, no longer. */
  deductible: ImportVatPart[];
  /** Booked and not paid at the end of a day. */
  unpaidOn(day: string): ImportVatPart[];
  /** The same two, where what is taken back had been paid (issue 403). */
  careful: Pick<ImportVat, 'deductible' | 'unpaidOn'>;
  /**
   * Whether what can be deducted in a period is of its own imports alone, so
   * that nothing filed before changes it: 33312 was 0 the day before, and in
   * it nothing was taken back, nor paid back by customs.
   */
  alone(from: string, to: string): boolean;
  /** Taken back in a period, and customs' repayment isn't in the books. */
  notRepaid(from: string, to: string): Units;
}

interface Move {
  date: string;
  name: string;
  /** In the order they count on one day. */
  kind: 'booked' | 'owed' | 'paid' | 'back' | 'refund';
  amount: Units;
}
const ORDER: Move['kind'][] = ['booked', 'owed', 'paid', 'back', 'refund'];

interface Open {
  entry: string;
  amount: Units;
  /** Only this is VAT on 133. */
  ours: boolean;
}

/**
 * First in, first paid. Pure: the order is all there is to it.
 *
 * An entry that takes VAT back doesn't say of which import. Usually the unpaid
 * ones go first, and what was paid for it is there for another. `careful`: it
 * was a paid one, and its money pays nothing else. So less can be deducted.
 */
export function followImportVat(
  moves: Move[],
  upTo = '9999-12-31',
  careful = false
): { deductible: ImportVatPart[]; open: Open[] } {
  const deductible: ImportVatPart[] = [];
  const open: Open[] = [];
  const settled: Open[] = [];
  /** Paid before anything was booked for it. */
  let ahead = ZERO;
  /** Paid for what was taken back: only a refund takes it. */
  let released = ZERO;
  const settle = (date: string, of: Units) => {
    let left = of;
    while (left > ZERO && open.length) {
      const [first] = open;
      const amount = least(left, first.amount);
      left -= amount;
      first.amount -= amount;
      if (first.amount === ZERO) open.shift();
      settled.push({ ...first, amount });
      if (first.ours) deductible.push({ entry: first.entry, date, amount });
    }
    return left;
  };
  /** Takes the newest of a list first; what it finds nothing for is left. */
  const undo = (
    list: Open[],
    of: Units,
    which: (x: Open) => boolean,
    then: (x: Open) => void
  ) => {
    let left = of;
    for (let i = list.length - 1; i >= 0 && left > ZERO; i--) {
      if (!which(list[i])) continue;
      const amount = least(left, list[i].amount);
      left -= amount;
      const part = { ...list[i], amount };
      list[i].amount -= amount;
      if (list[i].amount === ZERO) list.splice(i, 1);
      then(part);
    }
    return left;
  };
  for (const m of [...moves].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) ||
      a.name.localeCompare(b.name)
  )) {
    if (m.date > upTo) break;
    const { date, amount } = m;
    if (m.kind === 'booked' || m.kind === 'owed') {
      open.push({ entry: m.name, amount, ours: m.kind === 'booked' });
      ahead = settle(date, ahead);
    } else if (m.kind === 'paid') ahead += settle(date, amount);
    else if (m.kind === 'back') {
      const ours = (x: Open) => x.ours;
      const unpaid = (of: Units) => undo(open, of, ours, () => undefined);
      const paid = (of: Units) =>
        undo(settled, of, ours, (x) => {
          deductible.push({ entry: x.entry, date, amount: -x.amount });
          // What was paid for it is there for the next.
          if (careful) released += x.amount;
          else ahead += x.amount;
        });
      if (careful) unpaid(paid(amount));
      else paid(unpaid(amount));
      ahead = settle(date, ahead);
    } else {
      const back = least(released, amount);
      released -= back;
      const beyond = back + least(ahead, amount - back);
      ahead -= beyond - back;
      const again: Open[] = [];
      undo(
        settled,
        amount - beyond,
        () => true,
        (x) => {
          again.unshift(x);
          if (x.ours)
            deductible.push({ entry: x.entry, date, amount: -x.amount });
        }
      );
      open.unshift(...again);
    }
  }
  return { deductible, open };
}

/** The accounts under 33312. */
export async function importVatAccounts(fyo: Fyo): Promise<Set<string>> {
  const found = new Set<string>();
  for (const { name } of (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { isGroup: false, rootType: 'Liability' },
  })) as { name: string }[])
    if (await isUnderCode(fyo, name, IMPORT_VAT_ACCOUNT)) found.add(name);
  return found;
}

/** All of it up to a day; null when nothing was ever booked on 33312. */
export async function importVatOf(
  fyo: Fyo,
  asOf: string
): Promise<ImportVat | null> {
  const imports = await importVatAccounts(fyo);
  if (!imports.size) return null;
  const rows = (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['referenceType', 'referenceName', 'date', 'debit', 'credit'],
      filters: { account: ['in', [...imports]], reverted: false } as never,
    })) as Record<string, unknown>[]
  ).map((r) => ({
    type: String(r.referenceType),
    name: String(r.referenceName),
    date: ledgerDateToISO(r.date) ?? '',
    net: u(r.debit) - u(r.credit),
  }));
  const moves: Move[] = [];
  const put = (kind: Move['kind'], name: string, date: string, v: Units) => {
    if (v > ZERO) moves.push({ kind, name, date, amount: v });
  };
  // An entry that books and pays at once has rows of nothing, or none at all:
  // so every entry with a line on these accounts, by its own lines.
  const entries = await entriesOn(fyo, [...imports]);
  const sides = new Map<string, boolean>();
  const onInput = async (account: string) => {
    if (!sides.has(account))
      sides.set(account, (await accountSideOf(fyo, account)) === 'purchase');
    return sides.get(account) as boolean;
  };
  const declarations = await customsDeclarations(fyo);
  const declared = declaredIn(
    declarations,
    bookedOf(declarations, await entryVatOf(fyo, declarations, imports))
  );
  const inDong = isInDong(fyo);
  // What can't be compared is theirs as a whole.
  const less = (of: Map<string, Units>, entry: string, v: Units) =>
    !inDong && of.has(entry) ? ZERO : above(v - (of.get(entry) ?? ZERO));
  for (const e of entries) {
    const lines = [];
    for (const l of e.lines)
      lines.push({
        ...l,
        onImports: imports.has(l.account),
        onInput: !imports.has(l.account) && (await onInput(l.account)),
      });
    // The books' beginning says what was owed, not what it was for.
    const x = importVatLines(
      e.opening ? lines.map((l) => ({ ...l, onInput: false })) : lines
    );
    put('booked', e.name, e.date, less(declared.booked, e.name, x.booked));
    put('back', e.name, e.date, -x.booked);
    put('paid', e.name, e.date, less(declared.paid, e.name, x.paid));
    // Money that comes in with it is customs paying back.
    put(e.moneyIn ? 'refund' : 'owed', e.name, e.date, x.owed);
  }
  const bills = new Map<string, Promise<boolean>>();
  for (const r of rows) {
    if (r.type === ModelNameEnum.JournalEntry) continue;
    if (r.type === ModelNameEnum.PurchaseInvoice && r.net > ZERO) {
      let owes = bills.get(r.name);
      if (!owes) bills.set(r.name, (owes = onSupplier(fyo, r.name)));
      if (await owes) continue;
    }
    put('paid', r.name, r.date, r.net);
    put('owed', r.name, r.date, -r.net);
  }
  const booked = moves
    .filter((m) => m.kind === 'booked' || m.kind === 'back')
    .filter((m) => m.date <= asOf)
    .map(({ name, date, kind, amount }) => ({
      entry: name,
      date,
      amount: kind === 'back' ? -amount : amount,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const by = (careful: boolean) => ({
    deductible: followImportVat(moves, asOf, careful).deductible,
    unpaidOn: (day: string) =>
      followImportVat(moves, day, careful)
        .open.filter((x) => x.ours)
        .map((x) => ({
          entry: x.entry,
          amount: x.amount,
          date: moves.find((m) => m.name === x.entry)?.date ?? day,
        })),
  });
  const alone = (from: string, to: string) =>
    rows.filter((r) => r.date < from).reduce((n, r) => n + r.net, ZERO) ===
      ZERO &&
    !moves.some(
      (m) =>
        (m.kind === 'back' || m.kind === 'refund') &&
        m.date >= from &&
        m.date <= to
    );
  const backLessRepaid = (from: string, to: string) =>
    moves
      .filter((m) => m.date >= from && m.date <= to)
      .reduce(
        (n, { kind, amount }) =>
          kind === 'back' ? n + amount : kind === 'refund' ? n - amount : n,
        ZERO
      );
  // The money can have come in before the entry that takes the VAT back.
  const notRepaid = (from: string, to: string) =>
    above(least(backLessRepaid(from, to), backLessRepaid('', to)));
  return { booked, ...by(false), careful: by(true), alone, notRepaid };
}

const isInDong = (fyo: Fyo) => companyCurrency(fyo) === 'VND';

/**
 * What the entries that declarations name put on 133 for imports: against
 * 33312, or all of it where one goes straight to the bank or a forwarder.
 */
export async function entryVatOf(
  fyo: Fyo,
  declarations: { entry: string | null }[],
  imports: Set<string>
): Promise<Map<string, EntryVat>> {
  const found = new Map<string, EntryVat>();
  const names = new Set(
    declarations.flatMap((d) => (d.entry ? [d.entry] : []))
  );
  for (const e of await entriesNamed(fyo, [...names])) {
    if (e.opening) continue;
    const lines = [];
    for (const l of e.lines) {
      const onImports = imports.has(l.account);
      const onInput =
        !onImports && (await accountSideOf(fyo, l.account)) === 'purchase';
      lines.push({ ...l, onImports, onInput });
    }
    const input = lines.some((l) => l.onImports)
      ? importVatLines(lines).booked
      : lines.reduce((n, l) => (l.onInput ? n + l.debit - l.credit : n), ZERO);
    if (input > ZERO)
      found.set(e.name, {
        date: e.date,
        input: isInDong(fyo) ? input : null,
      });
  }
  return found;
}

/** Whether a line of the bill has a tax that puts it on the supplier. */
async function onSupplier(fyo: Fyo, bill: string): Promise<boolean> {
  for (const { tax } of (await fyo.db.getAllRaw('PurchaseInvoiceItem', {
    fields: ['tax'],
    filters: { parent: bill },
  })) as { tax?: string | null }[])
    if (tax && (await importVatEffectOf(fyo, tax))) return true;
  return false;
}

/** So many names go into one question to the database. */
const NAMES = 500;
export const inParts = <T>(all: T[]) =>
  Array.from({ length: Math.ceil(all.length / NAMES) }, (_, i) =>
    all.slice(i * NAMES, (i + 1) * NAMES)
  );

/**
 * Of these, the entries with a line on 33312, by their own lines: whether all
 * of an entry's VAT is that of an import, or there is other VAT beside it, as
 * where a payment to customs has a cost's VAT on it (issue 470).
 */
export async function importKinds(fyo: Fyo, names: string[]) {
  const out = new Map<string, 'alone' | 'mixed'>();
  const accounts = names.length
    ? await importVatAccounts(fyo)
    : new Set<string>();
  if (!accounts.size) return out;
  const sides = new Map<string, Awaited<ReturnType<typeof accountSideOf>>>();
  for (const part of inParts(names))
    for (const { name, lines } of await entriesNamed(fyo, part)) {
      if (!lines.some((l) => accounts.has(l.account))) continue;
      const its = [];
      for (const l of lines) {
        const onImports = accounts.has(l.account);
        let side = sides.get(l.account);
        if (side === undefined)
          sides.set(l.account, (side = await accountSideOf(fyo, l.account)));
        const onInput = !onImports && side === 'purchase';
        its.push({ ...l, onImports, onInput, onSales: side === 'sales' });
      }
      const input = its
        .filter((l) => l.onInput)
        .reduce((n, l) => n + l.debit - l.credit, ZERO);
      const isAlone =
        importVatLines(its).booked === input && !its.some((l) => l.onSales);
      out.set(name, isAlone ? 'alone' : 'mixed');
    }
  return out;
}

/** The posted entries with a line on these accounts, with all their lines. */
async function entriesOn(fyo: Fyo, accounts: string[]) {
  const names = [
    ...new Set(
      (
        (await fyo.db.getAllRaw('JournalEntryAccount', {
          fields: ['parent'],
          filters: { account: ['in', accounts] },
        })) as { parent: string }[]
      ).map((r) => r.parent)
    ),
  ];
  return entriesNamed(fyo, names);
}

/** Those of them that are posted and stand, with all their lines. */
async function entriesNamed(fyo: Fyo, names: string[]) {
  if (!names.length) return [];
  const entries = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name', 'date', 'entryType'],
    filters: { name: ['in', names], submitted: true, cancelled: false },
  })) as { name: string; date: unknown; entryType?: string }[];
  const money = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name'],
        filters: {
          accountType: ['in', [AccountTypeEnum.Bank, AccountTypeEnum.Cash]],
        } as never,
      })) as { name: string }[]
    ).map((a) => a.name)
  );
  const found = [];
  for (const e of entries) {
    const lines = (
      (await fyo.db.getAllRaw('JournalEntryAccount', {
        fields: ['account', 'debit', 'credit'],
        filters: { parent: e.name },
      })) as Record<string, unknown>[]
    ).map((l) => ({
      account: String(l.account),
      debit: u(l.debit),
      credit: u(l.credit),
    }));
    found.push({
      name: e.name,
      date: dateToISO(e.date) ?? '',
      opening: e.entryType === 'Opening Entry',
      moneyIn: lines.some((l) => money.has(l.account) && l.debit > l.credit),
      lines,
    });
  }
  return found;
}

/** Parts of a span of days, added up by entry; those of nothing left out. */
export function importVatIn(
  parts: ImportVatPart[],
  from: string,
  to: string
): { amount: Units; entries: string[] } {
  const by = new Map<string, Units>();
  for (const p of parts)
    if (p.date >= from && p.date <= to)
      by.set(p.entry, (by.get(p.entry) ?? ZERO) + p.amount);
  return {
    amount: [...by.values()].reduce((a, b) => a + b, ZERO),
    entries: [...by].filter(([, v]) => v !== ZERO).map(([name]) => name),
  };
}
