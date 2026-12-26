/**
 * Pacioli (#109 part 2, agent r182): one tax account's entries, grouped by
 * document, with the other side of each entry, so a return can tie to the
 * account and name what doesn't fit. Shared by get_pit_return (3335) and
 * get_cit_quarters (3334).
 */
import type { Fyo } from 'fyo';
import {
  booksCurrency,
  exchangeAccounts,
} from 'models/regionalModels/vn/vndFigures';
import { OPENING_ENTRY_TYPE } from 'reports/statements/ledger';
import { formatUnits, parseUnits, Units, ZERO } from '../decimal';
import { ledgerDateToISO } from '../money';

export const taxMoney = (x: Units) => formatUnits(x, 2);
const u = (x: unknown) => parseUnits(String(x ?? 0)) ?? ZERO;

interface Row {
  account: string;
  party?: string | null;
  debit: unknown;
  credit: unknown;
  referenceType: string;
  referenceName: string;
  date: unknown;
}

export interface TaxDoc {
  schemaName: string;
  name: string;
  date: string;
  /** Credit − debit on the tax account: more than 0 adds to what is owed. */
  owed: Units;
  /** The other accounts' net debit − credit, by account. */
  other: Map<string, Units>;
  /**
   * agent r186: the parties on the document's payable lines (a supplier or
   * a foreign contractor), so a tax withheld for one is told apart.
   */
  payableParties: Set<string>;
  /** Issue 400: an opening entry; it says what was owed, never a payment. */
  opening: boolean;
  /** Its accounts that only hold an exchange difference on the money paid. */
  exchange: Set<string>;
  /** On books in another currency: đồng the books can't tell apart. */
  within?: Units;
  /** On such books: the other taxes that share its đồng. */
  sharedWith?: string[];
}

export interface AccountKinds {
  money: Set<string>;
  expense: Set<string>;
  /** agent r186: Payable accounts (a party's payable). */
  payable: Set<string>;
  /** agent r186: 821 and its sub-accounts, the CIT expense. */
  citExpense: Set<string>;
  /** Issue 400: each account's number. */
  numbers: Map<string, string>;
}

export async function accountKinds(fyo: Fyo): Promise<AccountKinds> {
  const rows = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountType', 'rootType', 'accountNumber'],
  })) as {
    name: string;
    accountType?: string;
    rootType?: string;
    accountNumber?: string;
  }[];
  return {
    numbers: new Map(rows.map((a) => [a.name, a.accountNumber ?? ''])),
    money: new Set(
      rows
        .filter((a) => a.accountType === 'Bank' || a.accountType === 'Cash')
        .map((a) => a.name)
    ),
    expense: new Set(
      rows.filter((a) => a.rootType === 'Expense').map((a) => a.name)
    ),
    payable: new Set(
      rows.filter((a) => a.accountType === 'Payable').map((a) => a.name)
    ),
    citExpense: new Set(
      rows
        .filter((a) => (a.accountNumber ?? '').startsWith('821'))
        .map((a) => a.name)
    ),
  };
}

/** The account's balance (credit − debit) on entries dated before `date`. */
export async function owedBefore(
  fyo: Fyo,
  account: string,
  date: string
): Promise<Units> {
  let b = ZERO;
  for (const r of (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['debit', 'credit', 'date'],
    filters: { account, reverted: false },
  })) as unknown as Row[]) {
    if ((ledgerDateToISO(r.date) ?? '') >= date) continue;
    b += u(r.credit) - u(r.debit);
  }
  return b;
}

/** The documents with an entry on `account` dated from `fromDate` to `toDate`. */
export async function taxDocs(
  fyo: Fyo,
  account: string,
  fromDate: string,
  toDate: string,
  payables: Set<string> = new Set()
): Promise<TaxDoc[]> {
  const docs = new Map<string, TaxDoc>();
  for (const r of (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['debit', 'credit', 'referenceType', 'referenceName', 'date'],
    filters: { account, reverted: false },
  })) as unknown as Row[]) {
    const date = ledgerDateToISO(r.date) ?? '';
    if (date < fromDate || date > toDate) continue;
    const key = `${r.referenceType}\u0000${r.referenceName}`;
    const doc = docs.get(key) ?? {
      schemaName: r.referenceType,
      name: r.referenceName,
      date,
      owed: ZERO,
      other: new Map<string, Units>(),
      payableParties: new Set<string>(),
      opening: false,
      exchange: new Set<string>(),
    };
    doc.owed += u(r.credit) - u(r.debit);
    docs.set(key, doc);
  }
  const entries = [...docs.values()].filter(
    (d) => d.schemaName === 'JournalEntry'
  );
  const byName = new Map(entries.map((d) => [d.name, d]));
  const onExchange = exchangeAccounts(fyo);
  const foreignBooks = booksCurrency(fyo) !== 'VND';
  for (let i = 0; i < entries.length; i += 500) {
    const names = entries.slice(i, i + 500).map((d) => d.name);
    for (const h of (await fyo.db.getAllRaw('JournalEntry', {
      fields: ['name', 'entryType'],
      filters: { name: ['in', names] } as never,
    })) as { name: string; entryType: string }[])
      if (h.entryType === OPENING_ENTRY_TYPE)
        byName.get(h.name)!.opening = true;
    const lines = (await fyo.db.getAllRaw('JournalEntryAccount', {
      fields: [
        'parent',
        'account',
        'currency',
        'fxAdjustment',
        'isExchangeDifference',
      ],
      filters: { parent: ['in', names] } as never,
    })) as Record<string, unknown>[];
    // Money of another currency: a manual line on an exchange account is its
    // difference too.
    const twoCurrencies = new Set(
      lines
        .filter((l) => l.currency && l.currency !== booksCurrency(fyo))
        .map((l) => l.parent as string)
    );
    for (const l of lines)
      if (
        l.fxAdjustment ||
        l.isExchangeDifference ||
        (onExchange.has(l.account as string) &&
          (foreignBooks || twoCurrencies.has(l.parent as string)))
      )
        byName.get(l.parent as string)!.exchange.add(l.account as string);
  }
  for (const doc of docs.values()) {
    for (const r of (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'party', 'debit', 'credit'],
      filters: {
        referenceType: doc.schemaName,
        referenceName: doc.name,
        reverted: false,
      },
    })) as unknown as Row[]) {
      if (r.account === account) continue;
      if (r.party && payables.has(r.account)) doc.payableParties.add(r.party);
      doc.other.set(
        r.account,
        (doc.other.get(r.account) ?? ZERO) + u(r.debit) - u(r.credit)
      );
    }
  }
  return [...docs.values()].sort(inDayOrder);
}

/** By day, then as they were entered: JV-999 comes before JV-1002. */
export const inDayOrder = (
  a: { date: string; name: string },
  b: { date: string; name: string }
) =>
  a.date.localeCompare(b.date) ||
  a.name.localeCompare(b.name, undefined, { numeric: true });

/** Issue 400: what left bank and cash in the document, net. */
export const moneyOut = (doc: TaxDoc, money: Set<string>): Units =>
  [...doc.other].reduce((n, [a, v]) => (money.has(a) ? n - v : n), ZERO);

/** Every other account of the document is in `set`. */
export const onlyAgainst = (doc: TaxDoc, set: Set<string>) =>
  [...doc.other.entries()].every(([a, v]) => v === ZERO || set.has(a));

/** A document as a returned row. */
export const docRow = (doc: TaxDoc, extra: Record<string, unknown> = {}) => ({
  schemaName: doc.schemaName,
  name: doc.name,
  date: doc.date,
  amount: taxMoney(doc.owed < ZERO ? -doc.owed : doc.owed),
  side: doc.owed < ZERO ? 'debit' : 'credit',
  against: [...doc.other.entries()]
    .filter(([, v]) => v !== ZERO)
    .map(([a]) => a),
  ...extra,
});
