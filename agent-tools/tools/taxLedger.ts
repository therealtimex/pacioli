/**
 * Pacioli (#109 part 2, agent r182): one tax account's entries, grouped by
 * document, with the other side of each entry, so a return can tie to the
 * account and name what doesn't fit. Shared by get_pit_return (3335) and
 * get_cit_quarters (3334).
 */
import type { Fyo } from 'fyo';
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
}

export interface AccountKinds {
  money: Set<string>;
  expense: Set<string>;
  /** agent r186: Payable accounts (a party's payable). */
  payable: Set<string>;
  /** agent r186: 821 and its sub-accounts, the CIT expense. */
  citExpense: Set<string>;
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
    };
    doc.owed += u(r.credit) - u(r.debit);
    docs.set(key, doc);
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
  return [...docs.values()].sort(
    (a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name)
  );
}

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
