/**
 * Issue 450: goods that came while the company paid VAT on revenue, on a bill
 * dated after its change to the deduction method. The return goes by the
 * bill's date and deducts the VAT. Decree 181/2025, Article 23(10), allows it
 * for purchases that arise from the change on; as we read it, with the goods.
 * It doesn't say so, so an accountant has to: named here, in no figure.
 *
 * Corrected on the return only, the VAT stays on 1331, and [22] of a later
 * return deducts it after all: so later ones go on naming it, as far as [22]
 * has VAT. Filed as Pacioli counts it, the VAT is used up, and [22] has none.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import {
  dayBefore,
  vatMethodHistory,
  whoCannotDeductOn,
} from 'models/vatMethod';
import { booksFromDay, microTaxGroupHistory } from 'models/microTaxGroup';
import {
  acrossOf,
  addDays,
  ASKED_DAYS,
  dayOf,
  inParts,
  INVOICE,
  isLive,
  listOf,
  postedIn,
} from './salesAcrossPeriods';
import { least } from './contractorTaxPaid';
import { formatUnits, parseUnits, Units, ZERO } from './decimal';
import { companyCurrency } from './helpers';
import type { Row } from './salesAcrossPeriods';
import type {
  BoughtBeforeDeduction,
  SaleAcross,
  SalesAcross,
} from './viewTypes';

const { PurchaseInvoice, JournalEntryLink, JournalEntry } = ModelNameEnum;
const text = (v: unknown) => String(v ?? '');

/** The last day up to `day` on which the company began to deduct VAT. */
export async function deductingSince(
  fyo: Fyo,
  day: string
): Promise<string | null> {
  const isOnRevenue = async (on: string) => {
    const who = (await whoCannotDeductOn(fyo, on))?.who;
    return who === 'direct' || who === 'micro';
  };
  const changes = [
    ...(await vatMethodHistory(fyo)).map((r) => r.effectiveFrom),
    ...(await microTaxGroupHistory(fyo)).map((r) => r.appliesFrom),
  ].filter((d) => d <= day);
  for (const from of [...new Set(changes)].sort().reverse()) {
    if (await whoCannotDeductOn(fyo, from)) return null;
    if (!(await isOnRevenue(dayBefore(from)))) continue;
    return from > (await booksFromDay(fyo)) ? from : null;
  }
  return null;
}

/**
 * What entries left of these bills' VAT on 1331. An entry comes off:
 * - the bills of the list that it is linked to, by its amount and no more;
 * - with no link, the one bill with exactly that VAT, or all of them if it is
 *   their sum. Where several have that VAT, one of them (`forSome`).
 *
 * One linked only to other documents doesn't count, nor one with a bank or
 * cash account: a refund, no correction. What an entry sets off against the
 * VAT on sales (`outputs`) is deducted, not taken off.
 */
async function stillOn(
  fyo: Fyo,
  found: SaleAcross[],
  { accounts, outputs }: { accounts: Set<string>; outputs: string[] },
  since: string,
  to: string
): Promise<{ bills: SaleAcross[]; vat: Units; forSome: Units }> {
  const ofEntries = {
    referenceType: JournalEntry,
    reverted: false,
  };
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'date', 'credit', 'debit', 'referenceName'],
    filters: { account: ['in', [...accounts, ...outputs]], ...ofEntries },
  })) as Row[];
  const off = new Map<string, Units>();
  for (const r of rows) {
    const day = dayOf(r);
    if (day < since || day > to) continue;
    const name = text(r.referenceName);
    const amount =
      (parseUnits(text(r.credit)) ?? ZERO) -
      (parseUnits(text(r.debit)) ?? ZERO);
    off.set(name, (off.get(name) ?? ZERO) + amount);
  }
  const money = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { accountType: ['in', ['Bank', 'Cash']] },
  })) as Row[];
  const paid = new Set(
    (
      (await fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['referenceName'],
        filters: {
          account: ['in', money.map((a) => text(a.name))],
          ...ofEntries,
        },
      })) as Row[]
    ).map((r) => text(r.referenceName))
  );
  const entries = [...off].filter(
    ([name, amount]) => amount > ZERO && !paid.has(name)
  );
  const links = await inParts(
    fyo,
    JournalEntryLink,
    ['parent', 'linkedType', 'linkedName'],
    'parent',
    entries.map(([name]) => name)
  );
  const left = new Map(found.map((x) => [x.name, parseUnits(x.vat) ?? ZERO]));
  const free: Units[] = [];
  const ofList = entries.map(([name, amount]) => {
    const its = links.filter((l) => text(l.parent) === name);
    if (!its.length) free.push(amount);
    const bills = its
      .filter((l) => l.linkedType === PurchaseInvoice)
      .map((l) => text(l.linkedName));
    return { amount, bills: bills.filter((bill) => left.has(bill)) };
  });
  // One for a single bill first: what is for several goes on what is left.
  ofList.sort((a, b) => a.bills.length - b.bills.length);
  for (const { amount, bills } of ofList) {
    let rest = amount;
    for (const bill of bills) {
      const took = least(rest, left.get(bill) ?? ZERO);
      left.set(bill, (left.get(bill) ?? ZERO) - took);
      rest -= took;
    }
  }
  const sum = () => [...left.values()].reduce((a, b) => a + b, ZERO);
  const sameAs = (amount: Units) =>
    [...left].filter(([, vat]) => vat === amount).map(([name]) => name);
  // Those that can be for one thing only, whatever their dates: each can leave
  // the exact sum, or a single bill, for another.
  for (let isFound = true; isFound; ) {
    const at = free.findIndex(
      (amount) => amount === sum() || sameAs(amount).length === 1
    );
    isFound = at >= 0;
    if (!isFound) break;
    const [amount] = free.splice(at, 1);
    const names = amount === sum() ? [...left.keys()] : sameAs(amount);
    names.forEach((name) => left.set(name, ZERO));
  }
  /** By an amount that several bills have: how many of them are off. */
  const some = new Map<Units, number>();
  for (const amount of free) {
    const same = sameAs(amount);
    if (!same.length) continue;
    const count = (some.get(amount) ?? 0) + 1;
    some.set(amount, count);
    if (count >= same.length) same.forEach((name) => left.set(name, ZERO));
  }
  let forSome = ZERO;
  for (const [amount, count] of some)
    if ([...left.values()].includes(amount)) forSome += amount * BigInt(count);
  return {
    bills: found.flatMap((x) => {
      const vat = left.get(x.name) ?? ZERO;
      return vat > ZERO ? [{ ...x, vat: formatUnits(vat, 2) }] : [];
    }),
    vat: sum() - forSome,
    forSome,
  };
}

/** Bills with VAT on `accounts` whose goods' or services' day isn't known. */
async function dayUnknown(
  fyo: Fyo,
  bills: Row[],
  accounts: Set<string>
): Promise<BoughtBeforeDeduction['maybe'] | null> {
  // All the VAT there is, less what has a day.
  const known = new Map(
    (await acrossOf(fyo, bills, null, '9999-12-31', { accounts })).map((x) => [
      x.name,
      x,
    ])
  );
  const open = bills.filter((r) => !known.has(text(r.name)));
  if (!open.length) return null;
  const notes = await inParts(
    fyo,
    PurchaseInvoice,
    INVOICE,
    'returnAgainst',
    open.map((r) => text(r.name))
  );
  const ofBill = new Map(open.map((r) => [text(r.name), text(r.name)]));
  for (const n of notes.filter(isLive))
    ofBill.set(text(n.name), text(n.returnAgainst));
  const vat = new Map<string, number>();
  for (const r of await inParts(
    fyo,
    ModelNameEnum.TaxSummary,
    ['parent', 'account', 'amount'],
    'parent',
    ofBill.keys()
  )) {
    if (!accounts.has(text(r.account))) continue;
    const parent = text(r.parent);
    const bill = ofBill.get(parent) ?? '';
    const amount = Math.abs(Number(r.amount));
    vat.set(bill, (vat.get(bill) ?? 0) + (parent === bill ? amount : -amount));
  }
  const rates = new Map(
    (
      await inParts(
        fyo,
        PurchaseInvoice,
        ['name', 'exchangeRate'],
        'name',
        open.map((r) => text(r.name))
      )
    ).map((r) => [text(r.name), Number(r.exchangeRate) || 1])
  );
  const found = open.flatMap((r) => {
    const name = text(r.name);
    const its = (vat.get(name) ?? 0) * (rates.get(name) ?? 1);
    if (its < 0.005) return [];
    return [
      {
        ...{ name, party: text(r.party), invoiceDate: dayOf(r) },
        vat: its.toFixed(2),
      },
    ];
  });
  if (!found.length) return null;
  return {
    count: found.length,
    vat: found.reduce((n, x) => n + Number(x.vat), 0).toFixed(2),
    currency: companyCurrency(fyo),
    bills: found,
  };
}

const named = (x: SalesAcross) =>
  x.sales
    .slice(0, 20)
    .map(
      (s) => `${s.name} (came on ${s.delivered}, billed on ${s.invoiceDate})`
    )
    .join('; ') + (x.count > 20 ? `; and ${x.count - 20} more` : '');

function messageOf(x: Omit<BoughtBeforeDeduction, 'message'>): string {
  const how =
    "Don't change the bill's date, don't take its VAT off, don't put it in [37], which is for VAT of earlier periods, and don't book it on the stock account by a journal entry.";
  return [
    ...(x.here
      ? [
          `Goods that came before ${
            x.since
          }, while the company paid VAT on revenue, on bills dated after it: ${named(
            x.here
          )}. ${x.here.vat} ${
            x.here.currency
          } of their VAT is on this return. As we read the law, it can't be deducted. The Human asks the accountant before this return is filed. If the accountant agrees, two things are corrected: this return, and account 1331, or a later return deducts the VAT after all. An entry on 1331 doesn’t change [25] here: the accountant corrects [25] on the return that is filed, and the lines worked out from it. ${how}`,
        ]
      : []),
    ...(x.still
      ? [
          `[22] can have ${x.still.vat} ${
            x.still.currency
          } of VAT for goods that came before ${
            x.since
          }, billed on an earlier return: ${named(x.still)}.${
            x.still.offForSome
              ? ` ${x.still.offForSome} ${x.still.currency} was taken off 1331 for some of these bills already, and the books don't say for which.`
              : ''
          } As we read the law, it can't be deducted. Even if your accountant has already made an entry, check both account 1331 and [25] on the return for the bill’s period with them before you file. An entry on 1331 doesn’t change [25] in Pacioli.`,
        ]
      : []),
    ...(x.maybe
      ? [
          `${x.maybe.count} bill(s) with ${x.maybe.vat} ${x.maybe.currency} of VAT are dated soon after ${x.since}, and the books don't say when the goods or services came. The Human looks at the delivery papers. If any came before that day, they ask the accountant before filing.`,
        ]
      : []),
    'No figure is changed.',
  ].join(' ');
}

/** What the return has to name; null for nothing. */
export async function boughtBeforeDeduction(
  fyo: Fyo,
  { fromDate, toDate }: { fromDate: string; toDate: string },
  about: {
    /** Where the VAT that the return deducts is. */
    accounts: Set<string>;
    /** The accounts of the VAT on sales: 33311 and those below it. */
    outputs: string[];
    /** Contractors, whose own VAT the return leaves out. */
    not: Set<string>;
    /** [22] when it is from the books, not from a filed [43]; else zero. */
    credit: Units;
  }
): Promise<BoughtBeforeDeduction | null> {
  const since = await deductingSince(fyo, toDate);
  if (!since) return null;
  const { accounts } = about;
  const billed = async (from: string, to: string) =>
    from > to
      ? []
      : (await postedIn(fyo, PurchaseInvoice, INVOICE, from, to)).filter(
          (r) => !about.not.has(text(r.party))
        );
  const start = since > fromDate ? since : fromDate;
  const bills = await billed(start, toDate);
  const came = (rows: Row[]) =>
    acrossOf(fyo, rows, null, dayBefore(since), { accounts });
  const lastAsked = addDays(since, ASKED_DAYS);
  const soon = bills.filter((r) => dayOf(r) <= lastAsked);
  const old =
    about.credit > ZERO && fromDate > since
      ? await came(await billed(since, dayBefore(fromDate)))
      : [];
  const on = old.length
    ? await stillOn(fyo, old, about, since, toDate)
    : { bills: [], vat: ZERO, forSome: ZERO };
  const still = listOf(fyo, on.bills, Infinity);
  const lists = {
    // All of them: the owner has to find each one's papers.
    here: listOf(fyo, await came(bills), Infinity),
    // No more VAT than [22] has.
    still: still && {
      ...still,
      vat: formatUnits(least(on.vat, about.credit), 2),
      ...(on.forSome > ZERO ? { offForSome: formatUnits(on.forSome, 2) } : {}),
    },
    maybe: await dayUnknown(fyo, soon, accounts),
  };
  const some = Object.entries(lists).filter(([, x]) => x);
  if (!some.length) return null;
  const found = {
    since,
    ...(Object.fromEntries(some) as Partial<typeof lists>),
  } as Omit<BoughtBeforeDeduction, 'message'>;
  return { ...found, message: messageOf(found) };
}
