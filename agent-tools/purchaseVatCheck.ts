/**
 * Pacioli (issue 287, part 2b, task wo1): posted purchases whose VAT isn't
 * where the company's VAT method puts it on their day. Read only: nothing is
 * corrected by itself, and nothing is refused.
 *
 * - **`toCost`:** VAT on 133 (or held for it until payment) from a day the
 *   company couldn't deduct it: posted before Pacioli put it into the cost,
 *   or before the owner saved a method or a tax group from an earlier day.
 * - **`toDeduct`:** the other way round: a bill whose VAT is in its cost, from
 *   a day that now counts as deduction (a method saved by mistake, and put
 *   right since).
 *
 * **What was already moved is taken off,** so the list becomes empty:
 * - a debit note counts with its bill;
 * - an entry linked to the bill or the entry (`links`, issue 231) takes off
 *   what it credits to 133, or debits to it for a bill in the cost;
 * - goods taken out of stock and brought in again at the price with VAT, both
 *   against 133, take off the difference, by item, the oldest bill on the
 *   list first: a stock movement can't be linked.
 *
 * **An entry that moved more than its purchases have to move now** is on the
 * other list, by itself, with what is too much (`tooMuch`): the bill was sent
 * back since, or its day counts otherwise since. An opposite entry linked to
 * it, or to the same bill, takes that off. A company that deducts may put a
 * bill's VAT into the cost for another reason, such as a purchase paid in
 * cash: that isn't too much, unless the day didn't count as deduction when the
 * entry was made. Goods taken out and brought in again before the method was
 * put right aren't listed: the steps say so.
 *
 * Any other entry (a settlement with 33311, one linked to nothing) isn't told
 * apart, so the balance of 133 is given beside the total.
 */
import type { Fyo } from 'fyo';
import type { Money } from 'pesa';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  heldBesides,
  heldTaxRows,
} from 'models/baseModels/Invoice/heldTaxRows';
import { inputVatOn, vatInCostOf } from 'models/baseModels/Invoice/vatInCost';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { getPeriodLock } from 'models/closing/periodLock';
import { companyToday } from 'models/companyTimeZone';
import { fiscalYearStartOn } from 'models/fiscalYear';
import {
  booksFromDay,
  MICRO_TAX_GROUP,
  microTaxGroupHistory,
  microTaxGroupOn,
} from 'models/microTaxGroup';
import {
  organizationTypeHistory,
  organizationTypeOn,
} from 'models/organizationType';
import { ModelNameEnum } from 'models/types';
import {
  dayBefore,
  VAT_METHOD,
  vatMethodHistory,
  vatMethodOn,
  VatMethodValue,
  whoCannotDeductOn,
} from 'models/vatMethod';
import { storedCalendarDate } from 'utils/dates';
import { moneyToString } from './money';

/** What the purchase was: each has its own step for the accountant. */
export type PurchaseKind = 'cost' | 'goods' | 'asset' | 'prepaid' | 'entry';

export interface PurchaseVatRow {
  schemaName: 'PurchaseInvoice' | 'JournalEntry';
  name: string;
  /** The day whose rule applies: the bill's own invoice date, else its date. */
  date: string;
  party: string | null;
  kinds: PurchaseKind[];
  /** What is left to move, in the company's currency. */
  amount: string;
  /** Its debit notes, counted in `amount`. */
  notes: string[];
  /** Its month is closed. */
  closed: boolean;
  /** An entry that moved this much more than its purchases have to move. */
  tooMuch?: true;
}

export interface PurchaseVatList {
  rows: PurchaseVatRow[];
  total: string;
}

type Raw = Record<string, unknown>;
interface Found {
  schemaName: PurchaseVatRow['schemaName'];
  name: string;
  day: string;
  party: string | null;
  notes: string[];
  amount: Money;
  tooMuch?: true;
}

const { PurchaseInvoice, JournalEntry, StockMovement } = ModelNameEnum;
const dayOf = (v: unknown) =>
  storedCalendarDate(v as Date | string) ?? String(v ?? '').slice(0, 10);
const posted = { submitted: true, cancelled: false };

/** The posted bills, each with its notes, by name. */
async function bills(fyo: Fyo, inCost: boolean) {
  const rows = (
    (await fyo.db.getAllRaw(PurchaseInvoice, {
      fields: [
        'name',
        'date',
        'invoiceDate',
        'party',
        'returnAgainst',
        'vatPostedTo',
      ],
      filters: posted,
    })) as Raw[]
  ).filter((r) => (r.vatPostedTo === 'Cost') === inCost);
  const byName = new Map<string, Found>();
  for (const r of rows)
    if (!r.returnAgainst)
      byName.set(String(r.name), {
        schemaName: 'PurchaseInvoice',
        name: String(r.name),
        day: dayOf(r.invoiceDate || r.date),
        party: (r.party as string) || null,
        notes: [],
        amount: fyo.pesa(0),
      });
  /** A note counts with its bill. */
  const of = new Map<string, Found>(byName);
  for (const r of rows) {
    const bill = byName.get(String(r.returnAgainst ?? ''));
    if (!bill) continue;
    bill.notes.push(String(r.name));
    of.set(String(r.name), bill);
  }
  return of;
}

type Test = (day: string) => Promise<boolean>;
type Take = (from: Found | undefined, most: Money) => Money;

/** Takes at most what is left, and gives what remains to be taken. */
const takeOff: Take = (from, most) => {
  if (!from || !from.amount.gt(0) || !most.gt(0)) return most;
  const part = from.amount.lt(most) ? from.amount : most;
  from.amount = from.amount.sub(part);
  return most.sub(part);
};

interface Entry extends Found {
  /** When it was drafted. */
  made: number;
}
const timeOf = (v: unknown) => new Date(v as string).getTime();

/** Posted entries but the opening ones, with what each has on `accounts`. */
async function entriesOn(fyo: Fyo, ledger: Raw[], accounts: Set<string>) {
  const entries = new Map<string, Entry>();
  for (const r of (await fyo.db.getAllRaw(JournalEntry, {
    fields: ['name', 'date', 'entryType', 'created'],
    filters: posted,
  })) as Raw[])
    if (r.entryType !== 'Opening Entry')
      entries.set(String(r.name), {
        made: timeOf(r.created),
        schemaName: 'JournalEntry',
        name: String(r.name),
        day: dayOf(r.date),
        party: null,
        notes: [],
        amount: fyo.pesa(0),
      });
  for (const r of ledger) {
    if (r.referenceType !== JournalEntry || !accounts.has(String(r.account)))
      continue;
    const at = entries.get(String(r.referenceName));
    if (at) at.amount = at.amount.add(net(fyo, r));
  }
  return entries;
}

const net = (fyo: Fyo, r: Raw) =>
  fyo.pesa(String(r.debit ?? 0)).sub(fyo.pesa(String(r.credit ?? 0)));

const ledgerOn = async (fyo: Fyo, accounts: string[]) =>
  accounts.length
    ? ((await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
        fields: [
          'referenceType',
          'referenceName',
          'account',
          'debit',
          'credit',
        ],
        filters: { account: ['in', accounts], reverted: false, reverts: null },
      })) as Raw[])
    : [];

/**
 * Whether the VAT method or the tax group saved by then said that the day's
 * VAT can't be deducted. A type changed since isn't looked at. `then` is when
 * the entry was drafted: one drafted before the save and posted after it counts
 * as made by right.
 */
async function couldNotThen(fyo: Fyo, day: string, then: number) {
  const savedBy = async (schemaName: string) => {
    const rows = (await fyo.db.getAllRaw(schemaName, {
      fields: ['name', 'created'],
    })) as Raw[];
    const seqs = new Set(
      rows.filter((r) => timeOf(r.created) <= then).map((r) => Number(r.name))
    );
    return (h: { seq: number; effectiveFrom: string }) => seqs.has(h.seq);
  };
  const { asks, ...method } = await vatMethodOn(fyo, day);
  if (asks) {
    const saved = await savedBy(VAT_METHOD);
    const inForce = method.history
      .filter(
        (h) =>
          h.effectiveFrom <= day &&
          (method.stretchFrom === null ||
            h.effectiveFrom >= method.stretchFrom) &&
          saved(h)
      )
      .pop();
    return inForce?.method === 'direct';
  }
  if ((await organizationTypeOn(fyo, day)) !== 'micro') return false;
  const micro = await microTaxGroupOn(fyo, day);
  const saved = await savedBy(MICRO_TAX_GROUP);
  const inForce = micro.history
    .filter(
      (h) =>
        h.appliesFrom <= day &&
        (micro.stretchFrom === null || h.effectiveFrom >= micro.stretchFrom) &&
        saved(h)
    )
    .pop();
  return !!inForce && inForce.vat !== 'deduction';
}

interface Mover {
  entry: Entry;
  /** The bills it links, a note as its bill. */
  bills: Found[];
  entries: Entry[];
}

/** The entries with something on 133 that link a purchase or are linked. */
async function moversOf(
  fyo: Fyo,
  entries: Map<string, Entry>,
  billOf: (name: string) => Found | undefined
): Promise<Mover[]> {
  const having = [...entries.values()].filter((e) => !e.amount.isZero());
  if (!having.length) return [];
  const links = (await fyo.db.getAllRaw('JournalEntryLink', {
    fields: ['parent', 'linkedType', 'linkedName', 'idx'],
    filters: { parent: ['in', having.map((e) => e.name)] },
    orderBy: 'idx',
    order: 'asc',
  })) as Raw[];
  const movers = new Map<Entry, Mover>();
  const mover = (entry: Entry) => {
    const at = movers.get(entry) ?? { entry, bills: [], entries: [] };
    movers.set(entry, at);
    return at;
  };
  for (const l of links) {
    const from = entries.get(String(l.parent))!;
    const name = String(l.linkedName);
    const bill = l.linkedType === PurchaseInvoice ? billOf(name) : undefined;
    const entry = l.linkedType === JournalEntry ? entries.get(name) : undefined;
    if (bill) mover(from).bills.push(bill);
    if (entry && entry !== from) {
      mover(from).entries.push(entry);
      mover(entry);
    }
  }
  return [...movers.values()];
}

/** An entry and its opposite, linked to it or to the same bill, are neither. */
function takeOpposites(credits: Mover[], debits: Mover[], own: Set<Found>) {
  for (const d of debits)
    for (const c of credits) {
      const opposite =
        d.entries.includes(c.entry) ||
        d.bills.some((b) => c.bills.includes(b)) ||
        // One that books a purchase's VAT itself is what `c` moves.
        (c.entries.includes(d.entry) && !own.has(d.entry));
      if (!opposite) continue;
      const back = c.entry.amount.neg();
      const part = back.sub(takeOff(d.entry, back));
      c.entry.amount = c.entry.amount.add(part);
    }
}

/**
 * Both lists, by `cannot`. `goodsOf`: whose goods were taken out and brought
 * in again, by their day, those of the first test before those of the next. A
 * bill of any other day is never one: its VAT is on 133 by right.
 */
async function bothLists(
  fyo: Fyo,
  cannot: Test,
  goodsOf: Test[] = [cannot]
): Promise<{ toCost: Found[]; toDeduct: Found[] }> {
  const { ours, holding } = await inputVatOn(fyo);
  const ledger = await ledgerOn(fyo, [...new Set([...ours, ...holding])]);
  const on133 = await bills(fyo, false);
  const inCost = await bills(fyo, true);
  if (!ledger.length && !inCost.size) return { toCost: [], toDeduct: [] };
  const entries = await entriesOn(fyo, ledger, ours);
  const wrong = new Set(await onDays([...new Set(on133.values())], cannot));
  const moves = new Set<string>();
  for (const r of ledger) {
    const name = String(r.referenceName);
    const at =
      r.referenceType === PurchaseInvoice ? on133.get(name) : undefined;
    if (at) at.amount = at.amount.add(net(fyo, r));
    if (r.referenceType === StockMovement && ours.has(String(r.account)))
      moves.add(name);
  }
  const { deductible, unknown } = await inTheCost(fyo, inCost, cannot);

  const movers = await moversOf(
    fyo,
    entries,
    (name) => on133.get(name) ?? inCost.get(name)
  );
  const costBills = new Set(inCost.values());
  const credits = movers.filter((m) => m.entry.amount.lt(0));
  const debits = movers.filter((m) => m.entry.amount.gt(0));
  const own = new Set<Found>(
    debits
      .filter(
        (d) =>
          !d.bills.some((b) => costBills.has(b)) &&
          !d.entries.some((e) => e.amount.lt(0))
      )
      .map((d) => d.entry)
  );
  takeOpposites(credits, debits, own);

  // Those that link least go first: another may have more to choose from.
  const least = (a: Mover, b: Mover) =>
    a.bills.length + a.entries.length - b.bills.length - b.entries.length;
  const toCost: Found[] = [];
  const toDeduct: Found[] = [...deductible];
  const tooMuch = (entry: Entry, amount: Money): Found => ({
    ...entry,
    amount,
    tooMuch: true,
  });
  const ownWrong = new Set(await onDays([...entries.values()], cannot));
  for (const { entry, bills: of, entries: about } of credits.sort(least)) {
    let rest = entry.amount.neg();
    const purchases = [...of, ...about.filter((e) => e.amount.gt(0))];
    for (const f of purchases)
      if (wrong.has(f) || (own.has(f) && ownWrong.has(f)))
        rest = takeOff(f, rest);
    if (!rest.gt(0)) continue;
    const days = [...new Set([...of, ...about].map((f) => f.day))];
    for (const day of days)
      if ((await cannot(day)) || (await couldNotThen(fyo, day, entry.made))) {
        toDeduct.push(tooMuch(entry, rest));
        break;
      }
  }
  const moved = new Set<Found>();
  for (const { entry, bills: of } of debits.sort(least)) {
    const from = of.filter((b) => costBills.has(b));
    if (!from.length) continue;
    // By the bill's day, whatever its own.
    moved.add(entry);
    let rest = entry.amount;
    for (const f of from) rest = takeOff(f, rest);
    if (rest.gt(0) && !from.some((f) => unknown.has(f)))
      toCost.push(tooMuch(entry, rest));
  }
  if (moves.size) {
    const rank = new Map<Found, number>();
    for (const [i, test] of goodsOf.entries())
      for (const f of await onDays([...wrong], test))
        if (!rank.has(f)) rank.set(f, i);
    await takeRevalued(fyo, moves, ours, on133, rank);
  }
  const some = (f: Found) => f.amount.gt(0);
  return {
    toCost: [
      ...[...wrong].filter(some),
      ...[...ownWrong].filter((e) => some(e) && !moved.has(e)),
      ...toCost,
    ],
    toDeduct: toDeduct.filter(some),
  };
}

/** Goods taken out and brought in again, both against 133. */
async function takeRevalued(
  fyo: Fyo,
  moves: Set<string>,
  ours: Set<string>,
  of: Map<string, Found>,
  rank: Map<Found, number>
) {
  const items = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.StockMovementItem, {
        fields: ['parent', 'item', 'account'],
        filters: { parent: ['in', [...moves]] },
      })) as Raw[]
    )
      .filter((r) => ours.has(String(r.account)))
      .map((r) => JSON.stringify([r.parent, r.item]))
  );
  const raised = new Map<string, Money>();
  for (const e of (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['referenceName', 'item', 'value'],
    filters: {
      referenceType: StockMovement,
      referenceName: ['in', [...moves]],
    },
  })) as Raw[]) {
    if (!items.has(JSON.stringify([e.referenceName, e.item]))) continue;
    const item = String(e.item);
    raised.set(
      item,
      (raised.get(item) ?? fyo.pesa(0)).add(fyo.pesa(String(e.value ?? 0)))
    );
  }
  if (!raised.size) return;
  const lines = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoiceItem, {
    fields: ['parent', 'item'],
    filters: { item: ['in', [...raised.keys()]] },
  })) as Raw[];
  for (const [item, value] of raised) {
    let rest = value;
    const having = [
      ...new Set(
        lines
          .filter((l) => l.item === item)
          .map((l) => of.get(String(l.parent)))
      ),
    ].filter((f): f is Found => !!f && rank.has(f));
    for (const f of having.sort(
      (a, b) => rank.get(a)! - rank.get(b)! || a.day.localeCompare(b.day)
    ))
      rest = takeOff(f, rest);
  }
}

/**
 * The bills in the cost whose day counts as deduction, each with its VAT less
 * its notes. The shares are worked out from the tax templates as they are now,
 * as a cancel does: a bill whose template was given other accounts since isn't
 * found (`unknown`).
 */
async function inTheCost(
  fyo: Fyo,
  inCost: Map<string, Found>,
  cannot: Test
): Promise<{ deductible: Found[]; unknown: Set<Found> }> {
  // The day first: a company that never deducted loads none of them.
  const all = [...new Set(inCost.values())];
  const not = new Set(await onDays(all, cannot));
  const deductible = all.filter((f) => !not.has(f));
  const unknown = new Set<Found>();
  for (const [name, at] of deductible.length ? inCost : []) {
    if (not.has(at)) continue;
    const doc = (await fyo.doc.getDoc(PurchaseInvoice, name)) as Invoice;
    const shares = [...((await vatInCostOf(doc))?.shares.values() ?? [])];
    if (!shares.length) unknown.add(at);
    for (const share of shares) at.amount = at.amount.add(share);
  }
  return { deductible, unknown };
}

/** What each bill was for, by its lines' accounts. */
async function kindsOf(fyo: Fyo, found: Found[]) {
  const names = found
    .filter((f) => f.schemaName === PurchaseInvoice)
    .map((f) => f.name);
  const out = new Map<string, Set<PurchaseKind>>();
  if (!names.length) return out;
  const numbers = new Map(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name', 'accountNumber'],
      })) as Raw[]
    ).map((a) => [String(a.name), String(a.accountNumber ?? '')])
  );
  const kindOf = (account: unknown): PurchaseKind => {
    const n = numbers.get(String(account)) ?? '';
    // 154: work in progress, no goods to take out. 241: no asset yet.
    if (/^(15(?!4)|3389)/.test(n)) return 'goods';
    if (n.startsWith('21')) return 'asset';
    return n.startsWith('242') ? 'prepaid' : 'cost';
  };
  for (const l of (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoiceItem, {
    fields: ['parent', 'account'],
    filters: { parent: ['in', names] },
  })) as Raw[]) {
    const at = out.get(String(l.parent)) ?? new Set();
    out.set(String(l.parent), at.add(kindOf(l.account)));
  }
  return out;
}

const KINDS: PurchaseKind[] = ['cost', 'goods', 'asset', 'prepaid', 'entry'];

async function listed(fyo: Fyo, found: Found[]): Promise<PurchaseVatList> {
  const kinds = await kindsOf(fyo, found);
  const { lockDate } = await getPeriodLock(fyo);
  return {
    rows: found
      .sort(
        (a, b) => a.day.localeCompare(b.day) || a.name.localeCompare(b.name)
      )
      .map((f) => ({
        schemaName: f.schemaName,
        name: f.name,
        date: f.day,
        party: f.party,
        kinds:
          f.schemaName === JournalEntry
            ? ['entry']
            : KINDS.filter((k) => kinds.get(f.name)?.has(k)),
        amount: moneyToString(f.amount),
        notes: f.notes,
        closed: !!lockDate && f.day <= lockDate,
        ...(f.tooMuch ? { tooMuch: true as const } : {}),
      })),
    total: moneyToString(sumOf(fyo, found)),
  };
}

/** Those whose day the test holds for; each day is asked once. */
async function onDays(found: Found[], test: Test) {
  const asked = new Map<string, boolean>();
  const out: Found[] = [];
  for (const f of found) {
    if (!asked.has(f.day)) asked.set(f.day, await test(f.day));
    if (asked.get(f.day)) out.push(f);
  }
  return out;
}

const numbered = async (fyo: Fyo, number: string) =>
  (
    (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name', 'accountNumber'],
    })) as Raw[]
  )
    .filter((a) => String(a.accountNumber ?? '').startsWith(number))
    .map((a) => String(a.name));

/** Debit less credit on the accounts whose number starts so, before a day. */
async function balance(fyo: Fyo, number: string, before?: string) {
  const accounts = await numbered(fyo, number);
  let sum = fyo.pesa(0);
  if (!accounts.length) return sum;
  for (const r of (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['date', 'debit', 'credit'],
    filters: { account: ['in', accounts] },
  })) as Raw[])
    if (!before || dayOf(r.date) < before)
      sum = sum
        .add(fyo.pesa(String(r.debit ?? 0)))
        .sub(fyo.pesa(String(r.credit ?? 0)));
  return sum;
}

export interface PurchaseVatCheck {
  toCost: PurchaseVatList;
  toDeduct: PurchaseVatList;
  /** The balance of 133 now. */
  balance133: string;
  /** What entries moved too much from 133 to the cost: it is missing there. */
  movedTooMuch?: string;
  /** One of `toCost` is dated before this financial year. */
  earlierYear?: true;
  /** The same of `toDeduct`. */
  earlierYearToDeduct?: true;
  /**
   * 133 also has VAT from before this day, on which the company stopped
   * deducting: its balance doesn't show what was already moved.
   */
  earlierVatBefore?: string;
}

const sumOf = (fyo: Fyo, found: Found[]) =>
  found.reduce((a, f) => a.add(f.amount), fyo.pesa(0));
const missingOn133 = (fyo: Fyo, toDeduct: Found[]) =>
  sumOf(
    fyo,
    toDeduct.filter((f) => f.tooMuch)
  );

/** Null for a company that isn't Vietnamese. */
export async function purchaseVatCheck(
  fyo: Fyo
): Promise<PurchaseVatCheck | null> {
  if (!isVietnamCompany(fyo)) return null;
  const cannot = async (day: string) => !!(await whoCannotDeductOn(fyo, day));
  const found = await bothLists(fyo, cannot);
  const toCost = await listed(fyo, found.toCost);
  const toDeduct = await listed(fyo, found.toDeduct);
  const missing = missingOn133(fyo, found.toDeduct);
  const today = await companyToday(fyo);
  const year = await fiscalYearStartOn(fyo, today);
  const stopped = toCost.rows.length
    ? await stoppedWithSomeLeft(fyo, today, fyo.pesa(toCost.total).sub(missing))
    : null;
  return {
    toCost,
    toDeduct,
    balance133: moneyToString(await balance(fyo, '133')),
    ...(missing.gt(0) ? { movedTooMuch: moneyToString(missing) } : {}),
    ...(toCost.rows.some((r) => r.date < year) ? { earlierYear: true } : {}),
    ...(toDeduct.rows.some((r) => r.date < year)
      ? { earlierYearToDeduct: true }
      : {}),
    ...(stopped ? { earlierVatBefore: stopped.day } : {}),
  };
}

/** The first period the return 01/GTGT is given for (vatReturn.ts). */
const RETURN_FROM = '2026-07';

export interface VatMethodPreview {
  method: VatMethodValue;
  effectiveFrom: string;
  /** Months until today whose return 01/GTGT is no longer given, or now is. */
  months: string[];
  /** Posted purchases whose VAT would then be in the wrong place. */
  purchases: { count: number; vat: string };
}

/**
 * What saving `method` from `from` would change of what is already there,
 * before it is saved. Nothing posted changes by it.
 */
export async function vatMethodPreview(
  fyo: Fyo,
  method: VatMethodValue,
  from: string,
  today: string
): Promise<VatMethodPreview> {
  const later = (await vatMethodHistory(fyo))
    .map((h) => h.effectiveFrom)
    .filter((d) => d > from)
    .sort()[0];
  const changes = async (day: string) => {
    if (day < from || (later && day >= later)) return false;
    const { asks, inForce } = await vatMethodOn(fyo, day);
    return asks && (inForce?.method === 'direct') !== (method === 'direct');
  };
  const months: string[] = [];
  for (let m = from.slice(0, 7); m <= today.slice(0, 7); m = monthAfter(m)) {
    const day = `${m}-01` < from ? from : `${m}-01`;
    if (m >= RETURN_FROM && (await changes(day))) months.push(m);
  }
  const cannot = async (day: string) => !!(await whoCannotDeductOn(fyo, day));
  /** As it would count once it is saved. */
  const then = async (day: string) =>
    (await changes(day)) ? method === 'direct' : cannot(day);
  const now = await bothLists(fyo, cannot);
  const after = await bothLists(
    fyo,
    then,
    method === 'direct' ? [cannot, changes] : [then]
  );
  const found: Found[] = [];
  for (const side of ['toCost', 'toDeduct'] as const) {
    const had = new Map(
      now[side].map((f) => [`${f.schemaName} ${f.name}`, f.amount])
    );
    for (const f of after[side]) {
      const more = f.amount.sub(
        had.get(`${f.schemaName} ${f.name}`) ?? fyo.pesa(0)
      );
      if (more.gt(0)) found.push({ ...f, amount: more });
    }
  }
  return {
    method,
    effectiveFrom: from,
    months,
    purchases: {
      count: found.length,
      vat: moneyToString(sumOf(fyo, found)),
    },
  };
}

function monthAfter(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);
}

export interface InputVatChange {
  /** Stopped deducting: what the last return left, by the ledger. */
  left?: { date: string; amount: string };
  /** Started: what was bought before this day keeps its VAT in the cost. */
  startedOn?: string;
}

/**
 * The last day, up to today, that the company stopped or started deducting,
 * by its method, its tax group or its type.
 */
async function lastChange(fyo: Fyo, today: string) {
  const books = await booksFromDay(fyo);
  const days = [
    ...(await vatMethodHistory(fyo)).map((r) => r.effectiveFrom),
    ...(await microTaxGroupHistory(fyo)).map((r) => r.appliesFrom),
    ...(await organizationTypeHistory(fyo)).map((r) => r.effectiveFrom),
  ].filter((d) => d > books && d <= today);
  const stopped = !!(await whoCannotDeductOn(fyo, today));
  for (const day of [...new Set(days)].sort().reverse())
    if (!!(await whoCannotDeductOn(fyo, dayBefore(day))) !== stopped)
      return { day, stopped };
  return null;
}

/**
 * Stopping: the input VAT less 33311 the day before, with what is held until
 * payment, as [22] of the return reads it (issues 291 and 296). Null once 133
 * has no more than `listed`, what the list still has to move: the rest was
 * moved then.
 */
async function stoppedWithSomeLeft(fyo: Fyo, today: string, listed: Money) {
  const last = await lastChange(fyo, today);
  if (!last?.stopped) return null;
  const { day } = last;
  const { ours } = await inputVatOn(fyo);
  const held = await heldTaxRows(fyo);
  const heldFor = (to: Set<string>, before?: string) =>
    heldBesides(held, to)
      .filter((r) => !before || r.date < before)
      .reduce((a, r) => a.add(r.amount), fyo.pesa(0));
  const amount = (await balance(fyo, '133', day))
    .add(await balance(fyo, '33311', day))
    .add(heldFor(new Set([...ours, ...(await numbered(fyo, '33311'))]), day));
  const now = (await balance(fyo, '133')).add(heldFor(ours));
  return amount.gt(0) && now.gt(listed) ? { day, amount } : null;
}

/** What follows from the last stop or start, for the owner. */
export async function inputVatChange(
  fyo: Fyo,
  today: string
): Promise<InputVatChange> {
  if (!isVietnamCompany(fyo)) return {};
  const last = await lastChange(fyo, today);
  if (!last) return {};
  if (!last.stopped) return { startedOn: last.day };
  const cannot = async (day: string) => !!(await whoCannotDeductOn(fyo, day));
  const { toCost, toDeduct } = await bothLists(fyo, cannot);
  const left = await stoppedWithSomeLeft(
    fyo,
    today,
    sumOf(fyo, toCost).sub(missingOn133(fyo, toDeduct))
  );
  return left
    ? {
        left: {
          date: dayBefore(left.day),
          amount: moneyToString(left.amount),
        },
      }
    : {};
}
