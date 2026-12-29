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
async function deductingSince(fyo: Fyo, day: string): Promise<string | null> {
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
 * Those that an entry of 1331 is linked to, or takes exactly their VAT off.
 * What an entry sets off against the VAT on sales (`outputs`) is deducted, not
 * taken off.
 */
async function takenOff(
  fyo: Fyo,
  found: SaleAcross[],
  { accounts, outputs }: { accounts: Set<string>; outputs: string[] },
  since: string,
  to: string
): Promise<Set<string>> {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'date', 'credit', 'debit', 'referenceName'],
    filters: {
      account: ['in', [...accounts, ...outputs]],
      referenceType: JournalEntry,
      reverted: false,
    },
  })) as Row[];
  const off = new Map<string, number>();
  for (const r of rows) {
    const day = dayOf(r);
    if (day < since || day > to) continue;
    const name = text(r.referenceName);
    const amount = Number(r.credit) - Number(r.debit);
    off.set(name, (off.get(name) ?? 0) + amount);
  }
  const entries = [...off].filter(([, amount]) => amount > 0);
  const links = await inParts(
    fyo,
    JournalEntryLink,
    ['linkedType', 'linkedName'],
    'parent',
    entries.map(([name]) => name)
  );
  const linked = new Set(
    links
      .filter((l) => l.linkedType === PurchaseInvoice)
      .map((l) => text(l.linkedName))
  );
  const all = found.reduce((n, x) => n + Number(x.vat), 0);
  const isOff = (vat: number) =>
    entries.some(([, amount]) => Math.abs(amount - vat) < 0.005);
  return new Set(
    found
      .filter((x) => linked.has(x.name) || isOff(Number(x.vat)) || isOff(all))
      .map((x) => x.name)
  );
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

/** No more VAT than [22] has. */
function upTo(credit: Units, list: SalesAcross | null): SalesAcross | null {
  if (!list) return null;
  const vat = least(parseUnits(list.vat) ?? ZERO, credit);
  return { ...list, vat: formatUnits(vat, 2) };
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
          } of their VAT is on this return. As we read the law, it can't be deducted. The Human asks the accountant before this return is filed. If the accountant agrees, two things are corrected: this return, and account 1331, or a later return deducts the VAT after all. ${how}`,
        ]
      : []),
    ...(x.still
      ? [
          `[22] can have ${x.still.vat} ${
            x.still.currency
          } of VAT for goods that came before ${
            x.since
          }, billed on an earlier return: ${named(
            x.still
          )}. As we read the law, it can't be deducted. If the accountant has dealt with it already, there is nothing to do. If not, the Human asks them before this return is filed.`,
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
  const off = old.length
    ? await takenOff(fyo, old, about, since, toDate)
    : new Set<string>();
  const lists = {
    // All of them: the owner has to find each one's papers.
    here: listOf(fyo, await came(bills), Infinity),
    still: upTo(
      about.credit,
      listOf(
        fyo,
        old.filter((x) => !off.has(x.name)),
        Infinity
      )
    ),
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
