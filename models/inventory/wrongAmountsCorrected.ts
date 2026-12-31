/**
 * What the accountant's entries leave of a wrong amount (wrongAmounts.ts):
 * goods went back to the supplier, and the cost of goods sold and "goods
 * received, not yet invoiced" (3389) are off by the same sum. Pacioli doesn't
 * make such an entry.
 *
 * One rule (issues 357 and 366): what is off is what is off now, with all
 * posted entries that move 3389 and carry the number of the receipt, the bill
 * or the debit note. An entry of the same amount without a number may be the
 * correction, so it is only offered, and nobody is asked for another one
 * before a person has looked.
 *
 * Issue 368: where the documents say what is on 3389 (`byDocuments`), those
 * entries count too when nothing is off there: they may have put it off.
 */
import type { Fyo } from 'fyo';
import { AccountRootTypeEnum } from 'models/baseModels/Account/types';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { CORRECTION_LINK } from './receiptDiscountCorrection';
import { receivedNotBilledAccount } from './receiptDiscount';
import { decimalsOf } from './valuation';
import type { WrongAmounts } from './wrongAmounts';

export interface Correction {
  name: string;
  date: string;
  /** What it does to each cost account: below 0 it lowers it. */
  cost: { account: string; amount: Money }[];
}
/** An entry without a number that has a receipt's amount. */
export interface Offer extends Correction {
  receipt: string;
  /** Its reference and remark. */
  text: string;
  /** With it, 3389 and each cost account are right. */
  exact: boolean;
  /** With it only 3389 is right: what each cost account is then off by. */
  then: { account: string; amount: Money }[];
  /** Other receipts it fits: it corrects one of them at most. */
  also: string[];
  /** It names another receipt of the same goods (issue 368). */
  isKin: boolean;
}
/** An entry without a number that is the exact opposite of a correction. */
export interface Undone extends Correction {
  text: string;
  /** For which receipts that correction is. */
  receipts: string[];
  /** If it takes the correction back, 3389 is off by this. */
  amount: Money;
}
export interface Corrected {
  /** `entries` together take back all of the line's amounts. */
  done: boolean;
  /** Those that name one of the line's documents. */
  entries: Correction[];
  /** Each cost account over all years, with `entries`; without those at 0. */
  total: { account: string; amount: Money }[];
  /** Accounts that aren't a cost and that `entries` put something on. */
  elsewhere: string[];
  /** What is off on 3389 with `entries`; as without, for several with `off`. */
  open: WrongAmounts['open'];
  /** For a receipt that is still off, and that no entry names. */
  possible: Offer[];
  /** For a receipt that `entries` put right: it may be in twice. */
  again: Offer[];
  /** Then 3389 is off by this: once for receipts with the same amount. */
  againBy: { receipts: string[]; amount: Money }[];
  /** For a correction among `entries`: it may have been taken back. */
  undone: Undone[];
  /**
   * Exact opposites of those in `possible`, without a number either: each can
   * have taken one of them back, or another receipt's. Then the same for
   * `again`, less what is in `undone`.
   */
  opposite: Correction[];
  againOpposite: Correction[];
  /** Entries that take another one back, so that neither counts. */
  back: Correction[];
  /**
   * Issue 368: entries that name another receipt of the same goods, and that
   * its own amount doesn't explain. Here those of another amount; one of the
   * same is in `possible` or `again`.
   */
  kin: Offer[];
  /**
   * `entries` leave 3389 off by this, and the documents those on it name. Of
   * several receipts one each, when only their sum is nothing.
   */
  off: { amount: Money; documents: string[]; entries: Correction[] }[] | null;
}

export interface Entry {
  name: string;
  date: string;
  text: string;
  /** Documents in the books, by their number or a supplier's own. */
  documents: string[];
  /** Every number in its text, also another journal entry's. */
  numbers: string[];
  /** Debit less credit, by account. */
  net: Map<string, number>;
  /** Those of its accounts that are costs. */
  costs: Set<string>;
  /** The bill whose discount or VAT it moves, if the agent drafted it so. */
  link: string | null;
  /**
   * Issue 467: `link`, if it moves a part on goods and no other entry is about
   * the same: then it counts as a part of that bill. Otherwise it is weighed
   * with the others, as an accountant's own.
   */
  corrects: string | null;
}

/** A stock movement isn't one: a correction can name the stock's own. */
const NUMBERED = [
  ModelNameEnum.PurchaseReceipt,
  ModelNameEnum.PurchaseInvoice,
  ModelNameEnum.Shipment,
  ModelNameEnum.SalesInvoice,
  ModelNameEnum.Payment,
];
const tokensOf = (text: string) =>
  (text.match(/[\p{L}\p{N}](?:[\p{L}\p{N}./_-]*[\p{L}\p{N}])?/gu) ?? []).filter(
    (x) => x.length > 3 && /\p{N}/u.test(x) && /[^\p{N}./]/u.test(x)
  );

/**
 * The documents each number belongs to, without journal entries. A cancelled
 * one is none any more, and goods sent back are their receipt's.
 */
async function documentsOf(
  fyo: Fyo,
  numbers: string[]
): Promise<Map<string, string[]>> {
  const found = new Map<string, string[]>();
  if (!numbers.length) return found;
  const put = (number: string, name: string) =>
    found.set(number, [...(found.get(number) ?? []), name]);
  for (const table of NUMBERED)
    for (const { name, returnAgainst } of (await fyo.db.getAllRaw(table, {
      fields: [
        'name',
        ...(table === ModelNameEnum.PurchaseReceipt ? ['returnAgainst'] : []),
      ],
      filters: { name: ['in', numbers], cancelled: false },
    })) as { name: string; returnAgainst?: string | null }[])
      put(name, returnAgainst || name);
  for (const x of (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
    fields: ['name', 'supplierReference'],
    filters: { supplierReference: ['in', numbers], cancelled: false },
  })) as { name: string; supplierReference: string }[])
    put(x.supplierReference, x.name);
  return found;
}

const linesOf = async (fyo: Fyo, filters: Record<string, unknown>) =>
  (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['referenceName', 'account', 'debit', 'credit'],
    filters: {
      referenceType: ModelNameEnum.JournalEntry,
      reverted: false,
      ...filters,
    } as Record<string, string | boolean>,
  })) as {
    referenceName: string;
    account: string;
    debit: string;
    credit: string;
  }[];

async function entriesNamed(fyo: Fyo, names: string[]): Promise<Entry[]> {
  if (!names.length) return [];
  const heads = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name', 'date', 'referenceNumber', 'userRemark', CORRECTION_LINK],
    filters: { name: ['in', names], submitted: true, cancelled: false },
  })) as Record<string, string | null>[];
  const linked = heads.filter((h) => h[CORRECTION_LINK]).map((h) => h.name!);
  const onGoods = new Set(
    linked.length
      ? (
          (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
            fields: ['referenceName'],
            filters: {
              referenceType: ModelNameEnum.JournalEntry,
              referenceName: ['in', linked],
            },
          })) as { referenceName: string }[]
        ).map((e) => e.referenceName)
      : []
  );
  const rows = await linesOf(fyo, { referenceName: ['in', names] });
  const costs = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name'],
        filters: {
          name: ['in', [...new Set(rows.map((r) => r.account))]],
          rootType: AccountRootTypeEnum.Expense,
        },
      })) as { name: string }[]
    ).map((a) => a.name)
  );
  const textOf = (h: Record<string, string | null>) =>
    [h.referenceNumber, h.userRemark]
      .map((x) => (x ?? '').trim())
      .filter(Boolean)
      .join(', ');
  const documents = await documentsOf(fyo, [
    ...new Set(heads.flatMap((h) => tokensOf(textOf(h)))),
  ]);
  return heads.map((h) => {
    const net = new Map<string, number>();
    for (const r of rows.filter((x) => x.referenceName === h.name))
      net.set(
        r.account,
        (net.get(r.account) ?? 0) + Number(r.debit) - Number(r.credit)
      );
    const text = textOf(h);
    return {
      name: h.name!,
      date: String(h.date ?? '').slice(0, 10),
      text,
      documents: tokensOf(text).flatMap((x) => documents.get(x) ?? []),
      numbers: tokensOf(text),
      net,
      costs: new Set([...net.keys()].filter((a) => costs.has(a))),
      link: h[CORRECTION_LINK] || null,
      corrects: onGoods.has(h.name!) ? h[CORRECTION_LINK] : null,
    };
  });
}

const byDate = (a: Entry, b: Entry) =>
  a.date + a.name < b.date + b.name ? -1 : 1;

/**
 * Issue 467: `entries`, all of those on `account`. One that corrects a bill
 * keeps `corrects` only if no other, of any date, can be for the same or take
 * it back: none that names it, the bill's receipt or its bills, and none of
 * its amount or the opposite. One that the agent drafted for another bill is
 * for that one.
 */
async function withAloneOnly(
  fyo: Fyo,
  entries: Entry[],
  account: string
): Promise<Entry[]> {
  if (!entries.some((e) => e.corrects)) return entries;
  const bills = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
    fields: ['name', 'backReference', 'returnAgainst'],
  })) as Record<string, string | null>[];
  const sentBack = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceipt, {
    fields: ['name', 'returnAgainst'],
  })) as Record<string, string | null>[];
  const least = 0.5 / 10 ** decimalsOf(fyo);
  const on = (e: Entry) => e.net.get(account) ?? 0;
  return entries.map((e) => {
    if (!e.corrects) return e;
    const receipt = bills.find((b) => b.name === e.corrects)?.backReference;
    const its = bills.filter((b) => b.backReference === receipt);
    const names = new Set([e.name, e.corrects, ...its.map((b) => b.name!)]);
    if (receipt) names.add(receipt);
    for (const b of bills) if (names.has(b.returnAgainst!)) names.add(b.name!);
    for (const r of sentBack)
      if (receipt && r.returnAgainst === receipt) names.add(r.name!);
    const isAbout = (x: Entry) =>
      x.documents.some((n) => names.has(n)) ||
      [...names].some((n) => namesDocument(x.text, n)) ||
      Math.abs(Math.abs(on(x)) - Math.abs(on(e))) < least;
    const isOther = (x: Entry) => x !== e && (!x.link || x.link === e.link);
    return entries.some((x) => isOther(x) && isAbout(x))
      ? { ...e, corrects: null }
      : e;
  });
}

/** The posted journal entries on 3389 up to `toDate`, read once. */
export async function entriesOnOpenGoods(
  fyo: Fyo,
  toDate: string,
  on?: string
): Promise<Entry[]> {
  const account = on ?? receivedNotBilledAccount(fyo);
  if (!account) return [];
  const names = (await linesOf(fyo, { account })).map((r) => r.referenceName);
  const all = await entriesNamed(fyo, [...new Set(names)]);
  return (await withAloneOnly(fyo, all, account))
    .filter((e) => e.date <= toDate)
    .sort(byDate);
}

/**
 * `entries` and those that name one of `receipts` and only move an amount from
 * one cost account to another: that is how a wrong split is put right.
 * `also`: accounts that aren't a cost and that a correction put a part on.
 */
export async function withCostEntries(
  fyo: Fyo,
  entries: Entry[],
  receipts: string[],
  also: string[] = []
): Promise<Entry[]> {
  const account = receivedNotBilledAccount(fyo);
  if (!account || !receipts.length) return entries;
  const found = new Set<string>();
  const known = new Set(entries.map((e) => e.name));
  for (const h of (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name', 'referenceNumber', 'userRemark'],
    filters: { submitted: true, cancelled: false },
  })) as Record<string, string | null>[]) {
    const text = `${h.referenceNumber ?? ''} ${h.userRemark ?? ''}`;
    if (!known.has(h.name!) && receipts.some((r) => text.includes(r)))
      found.add(h.name!);
  }
  const more = await entriesNamed(fyo, [...found]);
  const isMove = (e: Entry) =>
    [...e.net.keys()].every((a) => e.costs.has(a) || also.includes(a));
  return [...entries, ...more.filter(isMove)].sort(byDate);
}

/** Whether `text` has the document's number, not only a part of one. */
export function namesDocument(text: string, document: string): boolean {
  const isPart = (c: string | undefined) => /[\p{L}\p{N}]/u.test(c ?? '');
  for (
    let i = text.indexOf(document);
    i >= 0;
    i = text.indexOf(document, i + 1)
  )
    if (!isPart(text[i - 1]) && !isPart(text[i + document.length])) return true;
  return false;
}

/** Whether `b` came after `e` and is its exact opposite. */
const undoes = (b: Entry, e: Entry, isZero: (n: number) => boolean) =>
  b.date + b.name > e.date + e.name && isOpposite(b, e, isZero);
const isOpposite = (b: Entry, e: Entry, isZero: (n: number) => boolean) =>
  b !== e &&
  [...new Set([...b.net.keys(), ...e.net.keys()])].every((a) =>
    isZero((b.net.get(a) ?? 0) + (e.net.get(a) ?? 0))
  );

/**
 * `entries` without each pair that takes itself back, and what took it back.
 * One that gives another entry's number ("takes back JV-1001") takes back that
 * one and no other; `names`: those of all the entries.
 */
function withoutTakenBack(
  entries: Entry[],
  names: { has(name: string): boolean },
  isZero: (n: number) => boolean,
  /** Without a number it can be for more than one receipt: it stays. */
  isAnyones: (e: Entry) => boolean = () => false
) {
  const left = [...entries];
  const back: Entry[] = [];
  const isFor = (b: Entry, e: Entry) => {
    const named = b.numbers.filter((x) => names.has(x));
    if (named.length) return named.includes(e.name);
    // Each for a document, and not the same one.
    const [x, y] = [b.documents, e.documents];
    if (!x.length && !y.length && isAnyones(b)) return false;
    return !x.length || !y.length || x.some((d) => y.includes(d));
  };
  for (const e of entries) {
    if (!left.includes(e)) continue;
    const b = left.find((x) => isFor(x, e) && undoes(x, e, isZero));
    if (!b) continue;
    left.splice(left.indexOf(e), 1);
    left.splice(left.indexOf(b), 1);
    back.push(b);
  }
  return { left, back };
}

/** One line by itself; `fits`: by receipt, the entries without a number. */
function ofLine(
  fyo: Fyo,
  line: WrongAmounts,
  entries: Entry[],
  all: WrongAmounts[],
  /** Those for others of its goods: see `Corrected.kin`. */
  kin: Entry[] = [],
  /** Too much for another receipt: see `tooMany`. */
  spare: Entry[] = []
) {
  const out: Corrected = {
    done: false,
    entries: [],
    total: [],
    elsewhere: [],
    open: line.open,
    possible: [],
    again: [],
    againBy: [],
    undone: [],
    opposite: [],
    againOpposite: [],
    back: [],
    kin: [],
    off: null,
  };
  const fits = new Map<string, Offer[]>();
  const account = receivedNotBilledAccount(fyo);
  /** Entries without a number that are the opposite of one of `of`. */
  let oppositeOf = (_: Offer[]): Correction[] => [];
  /** Its entries that name it, as they are counted. */
  let counted: Entry[] = [];
  if (!account || line.cant) return { out, fits, oppositeOf, counted };
  const decimals = decimalsOf(fyo);
  const isZero = (n: number) => Math.abs(n) < 10 ** -decimals / 2;
  const money = (n: number) => fyo.pesa(n.toFixed(decimals));
  const has = (e: Entry, documents: string[]) =>
    documents.some((d) => namesDocument(e.text, d));
  const papers = (l: WrongAmounts) => [
    ...l.documents,
    ...l.cancelled,
    ...l.returns,
  ];
  const others = all.filter(
    (l) => !l.receipts.some((r) => line.receipts.includes(r))
  );
  const shared = others.flatMap(papers);
  /** Those of the line's own papers that another line has too. */
  const common = papers(line).filter((d) => shared.includes(d));
  const isOthers = (e: Entry) =>
    !has(e, line.receipts) && others.some((l) => has(e, l.receipts));
  const own = [
    ...line.receipts,
    ...papers(line).filter((d) => !shared.includes(d)),
  ];
  const costs = new Map<string, number>();
  for (const c of line.cost)
    costs.set(c.account, (costs.get(c.account) ?? 0) + c.amount.float);
  const on = (e: Entry, a: string) => e.net.get(a) ?? 0;
  const sumOn = (of: Entry[], a: string) =>
    of.reduce((n, e) => n + on(e, a), 0);
  const totalWith = (of: Entry[]): [string, number][] => {
    if (line.isUnchecked) return [];
    const costsOf = of.flatMap((e) => [...e.costs]);
    return [...new Set([...costs.keys(), ...costsOf])]
      .filter((a) => a !== account)
      .map((a): [string, number] => [a, (costs.get(a) ?? 0) + sumOn(of, a)])
      .filter(([, n]) => !isZero(n));
  };
  const othersOf = (e: Entry) =>
    [...e.net].filter(([a, n]) => a !== account && !isZero(n));
  /** Between 3389 and costs alone. */
  const isBetween = (e: Entry) => othersOf(e).every(([a]) => e.costs.has(a));
  const fitsOpen = (e: Entry, amount: number) =>
    isBetween(e) && othersOf(e).length > 0 && isZero(on(e, account) + amount);
  const pick = (e: Entry): Correction => ({
    name: e.name,
    date: e.date,
    cost: othersOf(e)
      .filter(([a]) => e.costs.has(a) || costs.has(a))
      .map(([a, n]) => ({ account: a, amount: money(n) })),
  });

  const free = entries.filter((e) => !isOthers(e));
  // Without an amount on 3389 there, only what moves between costs counts.
  const isAsked = line.open.length > 0 || line.byDocuments.length > 0;
  let its = free.filter(
    (e) => has(e, own) && (isAsked || e.costs.size === e.net.size)
  );
  // Only by a bill that another line has too: one for each receipt.
  const isOn = (e: Entry) => !isZero(on(e, account));
  if (!its.some(isOn))
    for (const { amount } of line.open) {
      const e = free.find(
        (x) =>
          !its.includes(x) &&
          has(x, common) &&
          fitsOpen(x, amount.float) &&
          (line.stock.length ||
            line.isUnchecked ||
            othersOf(x).every(([a]) => costs.has(a)))
      );
      if (e) its = [...its, e];
    }
  // One that names a correction, not the receipt: "takes back JV-1001".
  for (let more = its; more.length; its = [...its, ...more])
    more = free.filter(
      (e) => !its.includes(e) && its.some((x) => namesDocument(e.text, x.name))
    );
  const accounts = [account, ...costs.keys()];
  /** The one receipt that an entry is for, by its number or its papers'. */
  const receiptOf = (e: Entry, seen: Entry[] = []): string | null => {
    const byNumber = line.receipts.filter((r) => namesDocument(e.text, r));
    const by = byNumber.length
      ? byNumber
      : line.papersOf.filter((p) => has(e, p.documents)).map((p) => p.receipt);
    if (by.length) return by.length === 1 ? by[0] : null;
    const other = its.find(
      (x) => x !== e && !seen.includes(x) && namesDocument(e.text, x.name)
    );
    return other ? receiptOf(other, [...seen, e]) : null;
  };
  const isNothing = (of: Entry[]) =>
    accounts.every((a) => isZero(sumOn(of, a)));
  // Each receipt's on their own: those of two that are off on opposite sides
  // add up to nothing too. Together if some can't be given to one.
  const nobodys = its.filter((e) => receiptOf(e) === null);
  const groups =
    line.open.length > 1 && isZero(sumOn(nobodys, account))
      ? [
          nobodys,
          ...line.receipts.map((r) => its.filter((e) => receiptOf(e) === r)),
        ]
      : [its];
  /** Together nothing, but each puts a year of its own right. */
  const isByYear = (of: Entry[]) => {
    const starts = [...new Set(line.cost.map((c) => c.yearStart))];
    if (line.open.length || line.isUnchecked || starts.length < 2) return false;
    const isIn = (e: Entry, start: string) =>
      e.date >= start &&
      e.date < `${Number(start.slice(0, 4)) + 1}${start.slice(4)}`;
    return (
      of.every((e) => starts.some((start) => isIn(e, start))) &&
      starts.every((start) => {
        const its = of.filter((e) => isIn(e, start));
        const all = [...costs.keys(), ...its.flatMap((e) => [...e.costs])];
        return all.every((a) =>
          isZero(
            line.cost
              .filter((c) => c.account === a && c.yearStart === start)
              .reduce((n, c) => n + c.amount.float, sumOn(its, a))
          )
        );
      })
    );
  };
  // Taken back: as if none were made, and they say nothing about others.
  const evened = groups.filter((of) => isNothing(of) && !isByYear(of)).flat();
  if (evened.length) its = its.filter((e) => !evened.includes(e));

  // Those between cost accounts alone say nothing about 3389.
  const moves = its.filter(isOn);
  const isFor = (receipt: string) =>
    line.open.length > 1
      ? moves.filter(
          (e) => receiptOf(e) === receipt || namesDocument(e.text, receipt)
        )
      : moves;
  const off =
    line.open.reduce((n, o) => n + o.amount.float, 0) + sumOn(its, account);
  const offBy = (n: number, of: Entry[]) => ({
    amount: money(n),
    documents: [...own, ...shared].filter((d) =>
      of.some((e) => namesDocument(e.text, d))
    ),
    entries: of.map(pick),
  });
  // Several receipts, an entry each: some aren't in yet, and the rest is right.
  const isPartly =
    line.open.length > 1 &&
    moves.every(
      (e) => line.open.filter((o) => isFor(o.receipt).includes(e)).length === 1
    ) &&
    line.open.every(
      ({ receipt, amount }) =>
        !isFor(receipt).length ||
        isZero(sumOn(isFor(receipt), account) + amount.float)
    );
  // The sum can be nothing while a receipt's own entries don't clear it: in
  // twice for two receipts, or both with the number of one.
  const offs =
    line.open.length > 1 &&
    isZero(off) &&
    moves.every((e) => receiptOf(e) !== null)
      ? line.receipts.flatMap((receipt) => {
          const of = moves.filter((e) => receiptOf(e) === receipt);
          const own = line.open.find((o) => o.receipt === receipt);
          const n = (own?.amount.float ?? 0) + sumOn(of, account);
          return of.length && !isZero(n) ? [offBy(n, of)] : [];
        })
      : [];
  const isOff =
    moves.length > 0 && !isPartly && (!isZero(off) || offs.length > 0);
  out.entries = its.map(pick);
  const shownWith = (of: Entry[]) =>
    totalWith(of)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([a, n]) => ({ account: a, amount: money(n) }));
  out.total = shownWith(its);
  out.elsewhere = [...new Set(its.flatMap((e) => [...e.net.keys()]))].filter(
    (a) =>
      !line.isUnchecked &&
      a !== account &&
      !its.some((e) => e.costs.has(a)) &&
      !isZero(sumOn(its, a))
  );
  if (isOff && line.open.length === 1)
    out.open = [{ ...line.open[0], amount: money(off) }];
  if (moves.length && !isOff)
    // One's entry can leave a sum of nothing while others are still off.
    out.open =
      isZero(off) && !isPartly
        ? []
        : line.open.filter((o) => !isFor(o.receipt).length);
  out.done =
    its.length > 0 &&
    (moves.length > 0 || !line.open.length) &&
    isZero(off) &&
    !out.open.length &&
    !line.stock.length &&
    !line.isUnchecked &&
    !totalWith(its).some(([a]) => costs.has(a));
  if (isOff) out.off = offs.length ? offs : [offBy(off, moves)];

  // Another document's isn't for these goods; a supplier's own number can be
  // this bill's. One that gives an entry's number ("replaces JV-1001") is for
  // what that one is for; if that one isn't on 3389, it says nothing.
  const byName = new Map(entries.map((e) => [e.name, e]));
  const isForThese = (e: Entry) => {
    const named = (x: Entry) => x.numbers.flatMap((n) => byName.get(n) ?? []);
    const all = new Set([e]);
    // A set also goes over what is added on the way.
    for (const x of all) for (const y of named(x)) all.add(y);
    const met = [...all];
    return (
      met.some((x) =>
        x.documents.some((d) => [...papers(line), ...line.receipts].includes(d))
      ) ||
      met.some((x) => !x.documents.length && !named(x).length) ||
      met.every((x) => !x.documents.length)
    );
  };
  const bare = entries.filter(
    (e) =>
      ![...its, ...evened].includes(e) &&
      (kin.includes(e) ||
        spare.includes(e) ||
        (free.includes(e) && !has(e, [...own, ...shared]) && isForThese(e)))
  );
  // Several receipts off by as much: which of them it is for, nobody can say.
  const isAnyones = (e: Entry) =>
    all
      .flatMap((l) => l.open)
      .filter(({ amount }) =>
        isZero(Math.abs(on(e, account)) - Math.abs(amount.float))
      ).length > 1;
  const { left, back } = withoutTakenBack(bare, byName, isZero, isAnyones);
  out.back = [...withoutTakenBack(evened, byName, isZero).back, ...back]
    .sort(byDate)
    .map(pick);
  if (!isOff)
    for (const e of moves) {
      const b = left.find(
        (x) =>
          !out.undone.some((u) => u.name === x.name) && undoes(x, e, isZero)
      );
      if (!b) continue;
      const its = line.open.map((o) => o.receipt);
      const named = its.filter((r) => isFor(r).includes(e));
      out.undone.push({
        ...pick(b),
        text: b.text,
        receipts: named.length ? named : its,
        amount: money(on(b, account)),
      });
    }
  const isRightWith = (e: Entry) =>
    !line.stock.length &&
    !line.isUnchecked &&
    isZero(off + on(e, account)) &&
    !totalWith([...its, e]).length;
  const offer = (e: Entry, receipt: string): Offer => ({
    ...pick(e),
    receipt,
    text: e.text,
    exact: isRightWith(e),
    then:
      line.stock.length || !isZero(off + on(e, account))
        ? []
        : shownWith([...its, e]),
    also: [],
    isKin: kin.includes(e),
  });
  for (const { receipt, amount } of line.open)
    fits.set(
      receipt,
      left
        .filter((e) => fitsOpen(e, amount.float))
        .map((e) => offer(e, receipt))
    );
  if (!out.off) {
    out.possible = out.open.flatMap((o) => fits.get(o.receipt) ?? []);
    out.kin = out.open.flatMap(({ receipt, amount }) =>
      left
        .filter(
          (e) =>
            kin.includes(e) &&
            !fitsOpen(e, amount.float) &&
            on(e, account) * amount.float < 0
        )
        .map((e) => offer(e, receipt))
    );
  }
  oppositeOf = (of) =>
    left
      .filter(
        (x) =>
          !x.documents.length &&
          !out.undone.some((u) => u.name === x.name) &&
          left.some(
            (e) => of.some((o) => o.name === e.name) && isOpposite(x, e, isZero)
          )
      )
      .map(pick);
  counted = moves.filter((e) => has(e, own));
  return { out, fits, oppositeOf, counted };
}

/**
 * Entries that a receipt has only through another entry's number ("same as
 * JV-1001") while its entries leave 3389 off: each can be meant for another
 * receipt that is off by as much.
 */
const tooMany = (lines: { out: Corrected }[], entries: Entry[]): Entry[] => {
  const named = new Set(
    lines.flatMap(({ out }) =>
      (out.off ?? []).flatMap((o) => o.entries.map((e) => e.name))
    )
  );
  return entries.filter((e) => !e.documents.length && named.has(e.name));
};

/**
 * Issue 366: an entry that is whole in several lines can bring each to nothing
 * by itself, while together they are still off. Then each says by how much.
 */
function weighTogether(
  fyo: Fyo,
  each: { line: WrongAmounts; out: Corrected; counted: Entry[] }[]
): void {
  const account = receivedNotBilledAccount(fyo);
  const decimals = decimalsOf(fyo);
  const met = new Set<WrongAmounts>();
  for (const first of each) {
    if (!account || met.has(first.line)) continue;
    const of = [first];
    // It also goes over what is added on the way.
    for (const x of of) {
      met.add(x.line);
      for (const y of each)
        if (!of.includes(y) && x.counted.some((e) => y.counted.includes(e)))
          of.push(y);
    }
    if (of.length < 2) continue;
    const its = [...new Set(of.flatMap((x) => x.counted))].sort(byDate);
    const amount = fyo.pesa(
      its
        .reduce(
          (n, e) => n + (e.net.get(account) ?? 0),
          of.flatMap((x) => x.line.open).reduce((n, o) => n + o.amount.float, 0)
        )
        .toFixed(decimals)
    );
    if (amount.isZero()) continue;
    const documents = of.flatMap((x) => x.line.receipts).sort();
    const entries = its.map(({ name, date }) => ({ name, date, cost: [] }));
    for (const { out } of of)
      if (!out.off && !out.open.length)
        Object.assign(out, {
          done: false,
          off: [{ amount, documents, entries }],
          possible: [],
          again: [],
          undone: [],
          kin: [],
        });
  }
}

/**
 * What `entries` leave of each line; `all`: the lines found with it. `its`:
 * the entries as they count for one line (wrongAmountsShares.ts).
 */
export function correctedAll(
  fyo: Fyo,
  all: WrongAmounts[],
  entries: Entry[],
  its: (line: WrongAmounts, entries: Entry[]) => Entry[] = (_, x) => x
): Map<WrongAmounts, Corrected> {
  const first = all.map((line) => ({
    line,
    ...ofLine(fyo, line, its(line, entries), all),
  }));
  // Those that clear a line's own amount are for that one alone.
  const used = new Set(
    first.flatMap(({ line, out }) =>
      line.open.length && !out.off ? out.entries.map((e) => e.name) : []
    )
  );
  const names = new Set(entries.map((e) => e.name));
  const isZero = (n: number) => Math.abs(n) < 10 ** -decimalsOf(fyo) / 2;
  const spare = tooMany(first, entries);
  const each = first.map((x) => {
    const forKin = entries.filter(
      (e) =>
        !used.has(e.name) &&
        !x.out.entries.some((y) => y.name === e.name) &&
        e.documents.some((d) => x.line.kin.includes(d))
    );
    // With those that name one of them: "takes back JV-1001".
    const more = entries.filter(
      (e) =>
        !forKin.includes(e) && forKin.some((y) => namesDocument(e.text, y.name))
    );
    const all_ = [...forKin, ...more].sort(byDate);
    const { left } = withoutTakenBack(all_, names, isZero);
    const kin = forKin.filter((e) => left.includes(e));
    return kin.length || spare.length
      ? {
          line: x.line,
          ...ofLine(fyo, x.line, its(x.line, entries), all, kin, spare),
        }
      : x;
  });
  weighTogether(fyo, each);
  const wanted = each.flatMap((x) => x.out.possible);
  for (const { line, out, fits, oppositeOf } of each) {
    out.opposite = oppositeOf(out.possible);
    for (const p of out.possible)
      p.also = wanted
        .filter((q) => q.name === p.name && q.receipt !== p.receipt)
        .map((q) => q.receipt);
    if (out.off || !out.entries.length) continue;
    // Receipts with the same amount have the same entries.
    const counted = new Map<string, Corrected['againBy'][number]>();
    for (const { receipt, amount } of line.open) {
      if (out.open.some((o) => o.receipt === receipt)) continue;
      const own = fits.get(receipt) ?? [];
      const key = own.map((p) => p.name).join(' ');
      const had = counted.get(key);
      if (had) {
        had.receipts.push(receipt);
        out.again.push(...own);
        continue;
      }
      // Receipts that no entry names take one each first.
      const taken = new Set(
        wanted
          .filter((q) => own.some((p) => p.name === q.name))
          .map((q) => q.receipt)
      );
      if (!own.length) continue;
      // Each can be for another one, or for this one too.
      const more = Math.max(own.length - taken.size, 1);
      out.again.push(...own);
      counted.set(key, { receipts: [receipt], amount: amount.mul(-more) });
    }
    out.againBy = [...counted.values()];
    out.againOpposite = oppositeOf(out.again);
  }
  return new Map(each.map((x) => [x.line, x.out]));
}

/** The same for one line. */
export const correctedBy = (
  fyo: Fyo,
  line: WrongAmounts,
  entries: Entry[],
  all: WrongAmounts[]
): Corrected => correctedAll(fyo, all, entries).get(line)!;
