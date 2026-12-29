/**
 * Issue 298: the VAT on the bills of the foreign contractors in use on the
 * return 01/GTGT. The return counts the VAT withheld for them, in the month
 * it is withheld, so the bill's own isn't deducted beside it. By whose VAT it
 * is (finance-architect, 2026-12-24):
 *
 * - against the supplier (331) or output VAT (33311): left out of [24];
 * - against 33312, VAT on imports: the company's own, paid at customs. Kept;
 * - of a contractor for whom no VAT is withheld (`notSubject`): kept, and
 *   named, as they may have issued a Vietnamese VAT invoice (Decree 181/2025
 *   Art. 21(2)(e)).
 *
 * Left out too, but in words of their own: a bill that has a Vietnamese VAT
 * invoice’s series and number, as for one bill the VAT is either charged or
 * withheld (the same, 2026-12-25).
 *
 * [23] is as it was: how it is filled for them waits for the accountant.
 */
import type { Fyo } from 'fyo';
import type { HeldTaxRow } from 'models/baseModels/Invoice/heldTaxRows';
import { IMPORT_VAT_ACCOUNT, isUnderCode } from 'models/baseModels/Tax/taxSide';
import { ModelNameEnum } from 'models/types';
import { dayBefore } from 'models/vatMethod';
import { getVatInvoiceList } from 'reports/vn/vatInvoiceList';
import type { Recounted, VatListResult } from 'reports/vn/vatInvoiceList';
import { formatUnits, parseUnits, Units, ZERO } from './decimal';
import { contractorsBy, FctSetups, FctTerms } from './fctSetup';
import { ledgerDateToISO } from './money';
import { vatPeriod } from './tools/taxPeriod';
import type { NotByBankRow, NotByBankView } from './viewTypes';

const u = (v: unknown): Units => parseUnits(String(v ?? 0)) ?? ZERO;

/**
 * Whether a bill's series and number are those of a Vietnamese VAT invoice
 * (Circular 91/2026 Art. 4): `C` or `K`, the year, three characters, and in
 * front the kind when it is given: 1, or 8 with a fee receipt. Not 2, a sales
 * invoice, which shows no VAT. A sign, not proof.
 */
export const isVietnamVatInvoice = (
  series: string | null | undefined,
  number: string | null | undefined
): boolean =>
  Boolean(number?.trim()) &&
  /^[18]?[CK]\d{2}[A-Z0-9]{3}$/i.test(series?.trim() ?? '');

export interface ContractorsInUse {
  parties: Set<string>;
  /** Of them, those for whom no VAT is withheld. */
  noVat: Set<string>;
}

/**
 * The contractors in use, and which of them have no VAT withheld. With one
 * named, the return for contractors lists every marked party too, also one
 * with no payment in the month: all of them are in `listed`.
 */
export function contractorsInUse(
  terms: FctTerms,
  listed: Set<string>,
  /** The terms given in the call, which win over the stored ones. */
  stated: { party: string; vatGroup?: string | null }[]
): ContractorsInUse {
  const parties = new Set(listed);
  const noVat = new Set<string>();
  const group = new Map([...terms].map(([party, d]) => [party, d.vatGroup]));
  for (const c of stated) if (c.vatGroup) group.set(c.party, c.vatGroup);
  for (const party of parties)
    if (group.get(party) === 'notSubject') noVat.add(party);
  return { parties, noVat };
}

export interface ContractorBill {
  invoice: string;
  isReturn: boolean;
  /** Below zero on a debit note. */
  vat: Units;
  /** Of it, what the contractor charges: not VAT the company owes itself. */
  charged: Units;
}

/** Never past zero, on either side; and nothing of nothing. */
const toZero = (vat: Units, less: Units): Units => {
  const rest = vat - less;
  return (vat > ZERO && rest > ZERO) || (vat < ZERO && rest < ZERO)
    ? rest
    : ZERO;
};

/**
 * The bills' VAT that isn't the company's own, from a purchase list: `left`
 * out of [24], and `kept` for contractors without VAT withheld.
 */
export function contractorBills(
  list: VatListResult,
  { parties, noVat }: ContractorsInUse
): { left: ContractorBill[]; kept: ContractorBill[]; total: Units } {
  const bills = new Map<
    string,
    Omit<ContractorBill, 'charged'> & { party: string }
  >();
  for (const r of list.rows) {
    if (!parties.has(r.party) || r.vatInCost) continue;
    const at = bills.get(r.invoice) ?? {
      invoice: r.invoice,
      party: r.party,
      isReturn: r.isReturn,
      vat: ZERO,
    };
    at.vat += u(r.vat);
    bills.set(r.invoice, at);
  }
  const own = new Map((list.importVat ?? []).map((i) => [i.invoice, u(i.vat)]));
  const owes = new Map((list.selfOwed ?? []).map((o) => [o.invoice, u(o.vat)]));
  const left: ContractorBill[] = [];
  const kept: ContractorBill[] = [];
  for (const { party, ...bill } of bills.values()) {
    const vat = toZero(bill.vat, own.get(bill.invoice) ?? ZERO);
    const charged = toZero(vat, owes.get(bill.invoice) ?? ZERO);
    if (!noVat.has(party)) {
      if (vat !== ZERO) left.push({ ...bill, vat, charged });
      continue;
    }
    // What the company owes itself has a note of its own (BILLS_OWE_VAT).
    if (charged !== ZERO) kept.push({ ...bill, vat: charged, charged });
  }
  return { left, kept, total: left.reduce((n, b) => n + b.vat, ZERO) };
}

/**
 * The most that [22] from the books can hold of such VAT: what the
 * contractors' bills before `day` put on input VAT, without VAT on imports
 * and all of it, though they may owe it on 33311: [22] isn't less by that any
 * more (issue 390). An entry that corrected it since isn't seen, hence "up to".
 */
export async function contractorVatBefore(
  fyo: Fyo,
  { parties, noVat }: ContractorsInUse,
  accounts: { inputs: string[]; output: string[] },
  held: HeldTaxRow[],
  day: string
): Promise<Units> {
  const theirs = [...parties].filter((p) => !noVat.has(p));
  if (!theirs.length) return ZERO;
  const bills = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
        fields: ['name', 'date'],
        filters: { party: ['in', theirs], submitted: true, cancelled: false },
      })) as { name: string; date: unknown }[]
    )
      .filter((b) => (ledgerDateToISO(b.date) ?? day) < day)
      .map((b) => b.name)
  );
  if (!bills.size) return ZERO;
  const kinds = new Map<string, 'input' | 'owed' | null>();
  const onInput = new Map<string, Units>();
  const add = (bill: string, vat: Units) =>
    onInput.set(bill, (onInput.get(bill) ?? ZERO) + vat);
  // Only a bill that owes VAT too has to be read line by line.
  const owing = new Set<string>();
  for (const r of (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit', 'referenceName'],
    filters: {
      referenceType: ModelNameEnum.PurchaseInvoice,
      referenceName: ['in', [...bills]],
      reverted: false,
    },
  })) as {
    account: string;
    debit: unknown;
    credit: unknown;
    referenceName: string;
  }[]) {
    if (!kinds.has(r.account))
      kinds.set(
        r.account,
        accounts.inputs.includes(r.account)
          ? 'input'
          : accounts.output.includes(r.account) ||
            (await isUnderCode(fyo, r.account, IMPORT_VAT_ACCOUNT))
          ? 'owed'
          : null
      );
    const kind = kinds.get(r.account);
    if (kind === 'input') add(r.referenceName, u(r.debit) - u(r.credit));
    if (kind === 'owed') owing.add(r.referenceName);
  }
  for (const h of held)
    if (h.schemaName === ModelNameEnum.PurchaseInvoice && bills.has(h.name))
      add(h.name, u(h.amount));

  let vat = ZERO;
  const only = new Set<string>();
  for (const [bill, amount] of onInput)
    if (owing.has(bill)) only.add(bill);
    else vat += amount;
  if (only.size) {
    const list = await getVatInvoiceList(fyo, {
      kind: 'purchase',
      fromDate: '0001-01-01',
      toDate: dayBefore(day),
      only,
      books: true,
    });
    for (const b of contractorBills(list, { parties, noVat }).left)
      vat += b.vat;
  }
  return vat > ZERO ? vat : ZERO;
}

/**
 * The purchases not paid by bank, without the contractors' bills: their VAT
 * isn't deducted in the first place, so it can't be lost. The list never has a
 * bill with VAT on imports. Not so for a bill whose own period deducted its
 * VAT, as the contractor wasn't in use when that return was due: it stays in
 * `off` and `toCheck`, with that period (`deductedIn`), as correcting that
 * return takes the same VAT off. `back` has none of theirs, whenever they were
 * named: what can be deducted for a payment now is the VAT withheld from it.
 * Nor has `toCheck` where it only asks whether VAT comes back: a debit note
 * for VAT that was off already, or a bill that fell due in an earlier period.
 * What a bank payment still saves (`inTime`) stays: the cost needs it too.
 */
export async function bankListWithout(
  view: NotByBankView | null,
  { parties, noVat }: ContractorsInUse,
  /** Null: nothing to compare with, as the contractors were given. */
  setups: FctSetups | null,
  kind: 'month' | 'quarter'
): Promise<NotByBankView | null> {
  if (!view) return view;
  const theirs = (r: NotByBankRow) =>
    parties.has(r.party) && !noVat.has(r.party);
  const then =
    (await setups?.deductedThen(
      [...view.off.rows, ...view.toCheck].filter(theirs),
      kind
    )) ?? new Map<string, string>();
  // Due before it was in the books, it comes off in its own period.
  const comesBack = (r: NotByBankRow, own: string) =>
    r.reason === 'offTwiceCash' ||
    (!!r.dueDate && r.dueDate < view.from && vatPeriod(own).toDate < view.from);
  const others = (rows: NotByBankRow[]) =>
    rows.flatMap((r) => {
      if (!theirs(r)) return [r];
      const deductedIn = then.get(r.bill);
      return deductedIn && !comesBack(r, deductedIn)
        ? [{ ...r, deductedIn }]
        : [];
    });
  const summed = (all: NotByBankView['off'], rows: NotByBankRow[]) => {
    // Its own total is rounded once; the rows are rounded one by one.
    if (rows.length === all.rows.length) return { ...all, rows };
    const total = rows.reduce((n, r) => n + u(r.vat), ZERO);
    return { rows, total: formatUnits(total, 0) };
  };
  return {
    ...view,
    off: summed(view.off, others(view.off.rows)),
    back: summed(
      view.back,
      view.back.rows.filter((r) => !theirs(r))
    ),
    toCheck: others(view.toCheck),
  };
}

/** By invoice, what `of` gives for its rows. */
const byInvoice = <T extends { invoice: string }>(
  rows: T[] | undefined,
  of: (row: T) => unknown
): Map<string, Units> => {
  const sums = new Map<string, Units>();
  for (const r of rows ?? [])
    sums.set(r.invoice, (sums.get(r.invoice) ?? ZERO) + u(of(r)));
  return sums;
};

/**
 * The list for `changes`, where these bills' own VAT is in neither figure. What
 * the older rules' causes still say of them: the VAT on imports that those
 * rules left out (`inputVat`); and why their value in [23] is another one, as
 * those rules had the contractor's VAT on 1332, or held, in it (`contractorVat`)
 * or not what the supplier isn't paid (`reverseCharge`).
 */
export function withoutBills(
  list: VatListResult,
  bills: ContractorBill[],
  /** By the older rules. */
  before: VatListResult
): VatListResult {
  const out = new Set(bills.map((b) => b.invoice));
  if (!out.size) return list;
  const net = byInvoice(list.rows, (r) => r.net);
  const oldNet = byInvoice(before.rows, (r) => r.net);
  const imports = byInvoice(list.importVat, (i) => i.vat);
  const oldImports = byInvoice(before.importVat, (i) => i.vat);
  const others = byInvoice(list.otherInputVat, (o) => o.vat);
  const newly = byInvoice(list.selfOwed, (o) => o.newlyCounted);
  const of = (sums: Map<string, Units>, bill: string) => sums.get(bill) ?? ZERO;

  const recounted: Recounted[] = [];
  for (const r of list.recounted ?? []) {
    const { invoice, why } = r;
    const moved = of(net, invoice) !== of(oldNet, invoice);
    const own = of(imports, invoice) - of(oldImports, invoice);
    if (!out.has(invoice)) recounted.push(r);
    else if (why === 'inputVat') {
      if (own !== ZERO) recounted.push(r);
      // What the company owes itself was never in their value.
      const theirs = toZero(of(others, invoice) - own, of(newly, invoice));
      if (moved && theirs !== ZERO)
        recounted.push({ invoice, why: 'contractorVat' });
    } else if (moved) recounted.push(r);
  }
  return {
    ...list,
    recounted,
    otherInputVat: [
      ...(list.otherInputVat ?? []).filter((o) => !out.has(o.invoice)),
      ...[...out].flatMap((invoice) => {
        const vat = of(imports, invoice) - of(oldImports, invoice);
        return vat === ZERO
          ? []
          : [{ invoice, account: '', vat: formatUnits(vat) }];
      }),
    ],
    selfPaid: formatUnits(
      [...out].reduce((n, bill) => n - of(newly, bill), u(list.selfPaid))
    ),
  };
}

/**
 * For the tax calendar, of these days' bills, in the books' currency: `vat`,
 * which the return leaves out of [24] and the ledger has on 1331; and `owed`,
 * what the same contractors' bills put on 33311 for the company itself. That
 * is foreign contractor tax (01/NTNN), so the return has it on no line either.
 */
export async function contractorVatIn(
  fyo: Fyo,
  inUse: ContractorsInUse,
  output: string[],
  fromDate: string,
  toDate: string
): Promise<{ vat: Units; owed: Units }> {
  const { dates, bills } = await contractorBillsIn(
    fyo,
    inUse,
    fromDate,
    toDate
  );
  if (!dates.size) return { vat: ZERO, owed: ZERO };
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['debit', 'credit'],
    filters: {
      account: ['in', output],
      referenceType: ModelNameEnum.PurchaseInvoice,
      referenceName: ['in', [...dates.keys()]],
      reverted: false,
    },
  })) as { debit: unknown; credit: unknown }[];
  return {
    vat: bills.total,
    owed: rows.reduce((n, r) => n + u(r.credit) - u(r.debit), ZERO),
  };
}

/** The bills of the contractors whose VAT is withheld, by their dates. */
async function contractorBillsIn(
  fyo: Fyo,
  inUse: ContractorsInUse,
  fromDate: string,
  toDate: string
) {
  const theirs = [...inUse.parties].filter((p) => !inUse.noVat.has(p));
  const dates = new Map<string, string>();
  const about = new Map<string, { party: string; returnOf: string | null }>();
  if (theirs.length && toDate >= fromDate)
    for (const b of (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
      fields: ['name', 'date', 'party', 'returnAgainst'],
      filters: { party: ['in', theirs], submitted: true, cancelled: false },
    })) as {
      name: string;
      date: unknown;
      party: string;
      returnAgainst?: string | null;
    }[]) {
      const on = ledgerDateToISO(b.date) ?? '';
      if (on < fromDate || on > toDate) continue;
      dates.set(b.name, on);
      about.set(b.name, { party: b.party, returnOf: b.returnAgainst || null });
    }
  const bills = contractorBills(
    dates.size
      ? await getVatInvoiceList(fyo, {
          kind: 'purchase',
          fromDate,
          toDate,
          only: new Set(dates.keys()),
          books: true,
        })
      : ({ rows: [] } as never),
    inUse
  );
  return { dates, bills, about };
}

export interface BillLeftOut {
  invoice: string;
  party: string;
  date: string;
  /** Below zero on a debit note, `returnOf` its bill. */
  vat: Units;
  returnOf: string | null;
}

/**
 * Issue 390: the input VAT that no return up to `toDate` deducts, by bill:
 * year by year with the contractors saved for that year's returns. With those
 * a caller names only for [22] (issue 391), where the caller states them for
 * the earlier returns too.
 */
export async function billsLeftOut(
  fyo: Fyo,
  /** The contractors in use in a year: the owner's saved ones, or as stated. */
  setups: FctSetups | ((year: string) => Promise<ContractorsInUse | null>),
  fromDate: string,
  toDate: string
): Promise<BillLeftOut[]> {
  const ans: BillLeftOut[] = [];
  for (let y = Number(fromDate.slice(0, 4)); y <= +toDate.slice(0, 4); y++) {
    const inUse =
      typeof setups === 'function'
        ? await setups(String(y))
        : await savedContractorsInUse(setups, String(y));
    if (!inUse) continue;
    const [first, last] = [`${y}-01-01`, `${y}-12-31`];
    const { dates, bills, about } = await contractorBillsIn(
      fyo,
      inUse,
      first > fromDate ? first : fromDate,
      last < toDate ? last : toDate
    );
    for (const { invoice, vat } of bills.left)
      ans.push({
        invoice,
        ...about.get(invoice)!,
        date: dates.get(invoice) ?? first,
        vat,
      });
  }
  return ans;
}

/**
 * The contractors in use on the return for `year` when the caller names none:
 * the owner's saved list and, with one on it, every marked party. Null: none.
 */
export async function savedContractorsInUse(
  setups: FctSetups,
  year: string
): Promise<ContractorsInUse | null> {
  const setup = await setups.at(year);
  const listed = contractorsBy(setup);
  return listed.size ? contractorsInUse(setup.terms, listed, []) : null;
}

/**
 * The bills of parties marked as foreign contractors, for a return with none
 * in use: their VAT is in [24], though the mark says that it is withheld. What
 * is left of each bill after its debit notes of the same period, where that is
 * above zero: a debit note alone takes back VAT that was deducted.
 */
export async function contractorsNotNamed(
  fyo: Fyo,
  purchases: VatListResult,
  terms: FctTerms
): Promise<{ documents: string[]; vat: Units } | null> {
  const marked = new Set(
    [...terms].filter(([, d]) => d.foreignContractor).map(([party]) => party)
  );
  const { left } = contractorBills(
    purchases,
    contractorsInUse(terms, marked, [])
  );
  const notes = left.filter((b) => b.isReturn).map((b) => b.invoice);
  const of = new Map(
    notes.length
      ? (
          (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
            fields: ['name', 'returnAgainst'],
            filters: { name: ['in', notes] },
          })) as { name: string; returnAgainst?: string | null }[]
        ).map((r) => [r.name, r.returnAgainst])
      : []
  );
  const rest = new Map<string, Units>();
  for (const b of left) if (!b.isReturn) rest.set(b.invoice, b.vat);
  for (const b of left) {
    const bill = of.get(b.invoice);
    const at = bill ? rest.get(bill) : undefined;
    if (bill && at !== undefined) rest.set(bill, at + b.vat);
  }
  const bills = [...rest].filter(([, vat]) => vat > ZERO);
  return bills.length
    ? {
        documents: bills.map(([name]) => name),
        vat: bills.reduce((n, [, vat]) => n + vat, ZERO),
      }
    : null;
}
