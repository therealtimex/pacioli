/**
 * Issue 379: once all that came is billed, and all in the debit notes went back,
 * what the papers of a bill have on goods received, not yet invoiced, is left
 * there: whichever goods went, and for whichever of its deliveries. By receipt
 * that often can't be told; for all of them together it is a fact. Read-only.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { storedCalendarDate } from 'utils/dates';
import { rowsBy, withDeliveries } from './deliveries';
import type { Live, Named } from './deliveries';
import type { LeftOpen } from './openAfterReturns';
import { entriesOnOpenGoods } from './wrongAmountsCorrected';
import type { Entry } from './wrongAmountsCorrected';
import { receivedNotBilledAccount } from './receiptDiscount';
import { decimalsOf } from './valuation';

type Row = Record<string, string | number | null>;
const { PurchaseReceipt, PurchaseInvoice } = ModelNameEnum;
const near = (n: number) => Math.round(n * 1e6) / 1e6;
const keyOf = (r: Row) => `${String(r.item)}\u0000${String(r.batch ?? '')}`;

/** The papers of the bills some of whose goods went back. */
interface Family {
  receipts: Named[];
  bills: Named[];
  notes: Named[];
  returns: Named[];
  /** One of its papers is a draft, or is dated after the day. */
  hasMore: boolean;
}

/** All of them, and those posted by the day. */
interface Read {
  receipts: Named[];
  invoices: Named[];
  isIn: (r: Named) => boolean;
}

async function readPapers(fyo: Fyo, toDate: string): Promise<Read | null> {
  const read = async (schemaName: string, more: string[] = []) =>
    (await fyo.db.getAllRaw(schemaName, {
      fields: [
        ...['name', 'date', 'returnAgainst', 'backReference', 'submitted'],
        ...['party', ...more],
      ],
      filters: { cancelled: false },
    })) as Named[];
  const isIn = (r: Named) =>
    Boolean(r.submitted) &&
    (storedCalendarDate(r.date as string) ?? '') <= toDate;
  const receipts = await read(PurchaseReceipt);
  if (!receipts.some((r) => r.returnAgainst && isIn(r))) return null;
  return {
    receipts,
    invoices: await read(PurchaseInvoice, ['exchangeRate']),
    isIn,
  };
}

/** By these receipts: the papers of their bills. */
function familyReader({ receipts, invoices, isIn }: Read) {
  const by = (rows: Named[]) => ({
    name: rowsBy(rows, 'name'),
    backReference: rowsBy(rows, 'backReference'),
    against: rowsBy(rows, 'returnAgainst'),
  });
  const [came, billed] = [by(receipts), by(invoices)];
  const live: Live<Named> = (schemaName, filters) => {
    const from = schemaName === PurchaseReceipt ? came : billed;
    const [field, [, names]] = Object.entries(filters)[0] as [
      'name' | 'backReference',
      [string, string[]]
    ];
    return Promise.resolve(from[field](names).filter(isIn));
  };
  return async (of: unknown[]): Promise<Family> => {
    const its = await withDeliveries(live, came.name(of).filter(isIn));
    const names = its.receipts.map((r) => r.name);
    const bills = its.bills.map((b) => b.name);
    const back = came.against(names);
    const notes = billed.against(bills);
    const all = [
      ...[...back, ...notes, ...billed.backReference(names)],
      ...came.backReference(bills),
    ];
    // The first one with goods that went back stands for all, as in the other
    // lists (openAfterReturns.ts).
    const at = (r: Named) =>
      `${storedCalendarDate(r.date as string) ?? ''}${r.name}`;
    const hasBack = (r: Named) =>
      back.some((b) => isIn(b) && b.returnAgainst === r.name);
    return {
      ...its,
      receipts: [...its.receipts].sort(
        (x, y) =>
          Number(hasBack(y)) - Number(hasBack(x)) || (at(x) < at(y) ? -1 : 1)
      ),
      notes: notes.filter(isIn),
      returns: back.filter(isIn),
      hasMore: all.some((r) => !isIn(r)),
    };
  };
}

async function familiesOf(read: Read): Promise<Family[]> {
  const familyOf = familyReader(read);
  const out: Family[] = [];
  const seen = new Set<string>();
  for (const r of read.receipts) {
    if (!r.returnAgainst || !read.isIn(r) || seen.has(String(r.returnAgainst)))
      continue;
    const its = await familyOf([r.returnAgainst]);
    for (const { name } of its.receipts) seen.add(name);
    out.push(its);
  }
  return out.filter((f) => f.receipts.length && f.bills.length);
}

/** Papers that wait for others, and the goods they wait for. */
interface Waiting {
  names: Set<string>;
  items: Set<string>;
}

/**
 * Where a paper can still come for these goods, as of today: what came later
 * than the day is here by now. An amount can be that paper's.
 */
async function waitingFor(
  fyo: Fyo,
  { receipts, invoices }: Read,
  items: string[],
  account: string
): Promise<Waiting[]> {
  const its = async (schemaName: string, more = {}) =>
    (await fyo.db.getAllRaw(schemaName, {
      fields: ['parent', 'item', 'batch', 'quantity'],
      filters: { item: ['in', items], ...more },
    })) as Row[];
  const linesOf = rowsBy(
    [
      ...(await its(ModelNameEnum.PurchaseReceiptItem)),
      ...(await its(ModelNameEnum.PurchaseInvoiceItem, { account })),
    ],
    'parent'
  );
  const out: Waiting[] = [];
  const add = (papers: Named[], goods: string[]) => {
    if (goods.length)
      out.push({
        names: new Set(papers.map((d) => d.name)),
        items: new Set(goods),
      });
  };
  const allOf = (d: Named) => linesOf([d.name]).map((l) => String(l.item));
  for (const d of [...receipts, ...invoices])
    if (!d.submitted) add([d], allOf(d));
  const isIn = (r: Named) => Boolean(r.submitted);
  const familyOf = familyReader({ receipts, invoices, isIn });
  const seen = new Set<string>();
  for (const r of receipts) {
    if (!isIn(r) || r.returnAgainst || seen.has(r.name)) continue;
    const f = await familyOf([r.name]);
    const papers = [...f.receipts, ...f.bills];
    for (const d of papers) seen.add(d.name);
    add(papers, toCome(f, linesOf));
  }
  // A bill whose goods haven't come at all.
  for (const b of invoices)
    if (isIn(b) && !b.returnAgainst && !seen.has(b.name)) add([b], allOf(b));
  return out;
}

/** Those of its goods not all billed, or not all of a note went back. */
function toCome(f: Family, linesOf: (names: unknown[]) => Row[]): string[] {
  const units = (of: Named[]) => {
    const out = new Map<string, number>();
    for (const l of linesOf(of.map((d) => d.name))) {
      const n = Math.abs(Number(l.quantity ?? 0));
      out.set(keyOf(l), near((out.get(keyOf(l)) ?? 0) + n));
    }
    return out;
  };
  const differing = (a: Map<string, number>, b: Map<string, number>) =>
    [...new Set([...a.keys(), ...b.keys()])].filter(
      (k) => (a.get(k) ?? 0) !== (b.get(k) ?? 0)
    );
  return [
    ...differing(units(f.receipts), units(f.bills)),
    ...differing(units(f.notes), units(f.returns)),
  ].map((k) => k.split('\u0000')[0]);
}

/** What each of them has on the account: more than 0 on its debit side. */
async function postedOn(
  fyo: Fyo,
  account: string,
  papers: Named[]
): Promise<Map<string, number>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'credit', 'referenceType', 'referenceName'],
    filters: {
      account,
      reverted: false,
      referenceName: ['in', papers.map((p) => p.name)],
    },
  })) as Row[];
  const out = new Map<string, number>();
  for (const r of rows) {
    const type = String(r.referenceType);
    if (type !== PurchaseReceipt && type !== PurchaseInvoice) continue;
    const at = out.get(String(r.referenceName)) ?? 0;
    const net = Number(r.debit ?? 0) - Number(r.credit ?? 0);
    out.set(String(r.referenceName), at + net);
  }
  return out;
}

/** Goods that a stock movement put on the account or took off it. */
async function movedOn(fyo: Fyo, account: string): Promise<Set<string>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.StockMovementItem, {
    fields: ['item'],
    filters: { account },
  })) as Row[];
  return new Set(rows.map((r) => String(r.item)));
}

/**
 * Whether 3389 has it still, by the accountant's entries of any day. An entry
 * counts for the bill whichever of its papers it names. One that Pacioli can't
 * put to one receipt, or that has no number, can be the correction: then no
 * amount is named, as nobody may book it twice.
 */
function isStillThere(
  f: Family,
  entries: Entry[],
  account: string,
  amount: number,
  slack: number
): boolean {
  const [first, ...others] = f.receipts.map((r) => r.name);
  const own = new Set([
    first,
    ...[...f.bills, ...f.notes].map((d) => d.name),
    ...f.returns.map((d) => d.name),
  ]);
  let left = amount;
  for (const e of entries) {
    const net = e.net.get(account) ?? 0;
    const isOwn = e.documents.some((d) => own.has(d));
    if (isOwn && e.documents.every((d) => own.has(d))) left += net;
    else if (isOwn || e.documents.some((d) => others.includes(d))) return false;
    else if (!e.documents.length && net * amount < 0) return false;
  }
  return left * amount > 0 && Math.abs(left) > slack;
}

const itemsIn = (linesOf: (names: unknown[]) => Row[], families: Family[]) => [
  ...new Set(
    linesOf(families.flatMap((f) => f.receipts).map((r) => r.name)).map((l) =>
      String(l.item)
    )
  ),
];

const isAbroad = (r: Named) => (Number(r.exchangeRate ?? 1) || 1) !== 1;

/** `left` by receipt; the amount of a whole bill where no receipt has one. */
export async function byFamily(
  fyo: Fyo,
  toDate: string,
  left: LeftOpen[]
): Promise<LeftOpen[]> {
  const account = receivedNotBilledAccount(fyo);
  if (!account) return left;
  const read = await readPapers(fyo, toDate);
  if (!read) return left;
  const families = await familiesOf(read);
  if (!families.length) return left;
  const papers = (f: Family) => [
    ...[...f.receipts, ...f.bills],
    ...[...f.notes, ...f.returns],
  ];
  const lines = async (schemaName: string, names: string[], more = {}) =>
    (await fyo.db.getAllRaw(schemaName, {
      fields: ['parent', 'item', 'batch', 'quantity'],
      filters: { parent: ['in', names], ...more },
    })) as Row[];
  const names = (of: (f: Family) => Named[]) =>
    families.flatMap(of).map((d) => d.name);
  const linesOf = rowsBy(
    [
      ...(await lines(
        ModelNameEnum.PurchaseReceiptItem,
        names((f) => [...f.receipts, ...f.returns])
      )),
      ...(await lines(
        ModelNameEnum.PurchaseInvoiceItem,
        names((f) => [...f.bills, ...f.notes]),
        { account }
      )),
    ],
    'parent'
  );
  const posted = await postedOn(fyo, account, families.flatMap(papers));
  const entries = await entriesOnOpenGoods(fyo, '9999-12-31');
  const moved = await movedOn(fyo, account);
  const least = 10 ** -decimalsOf(fyo);
  const sum = (of: Named[]) =>
    of.reduce((a, d) => a + (posted.get(d.name) ?? 0), 0);
  const out = new Map(left.map((x) => [x.receipt, x]));
  let waiting: Waiting[] | null = null;
  const money = (n: number) => fyo.pesa(n.toFixed(decimalsOf(fyo)));
  for (const f of families) {
    if (f.hasMore || !f.notes.length || toCome(f, linesOf).length) continue;
    const all = papers(f);
    const its = linesOf(all.map((d) => d.name));
    const slack = least * (its.length + 1);
    const amount = sum(all);
    if (Math.abs(amount) <= slack) continue;
    // Goods at another price than their bill's are told of by themselves.
    if (Math.abs(sum([...f.receipts, ...f.bills])) > slack) continue;
    if ([...f.bills, ...f.notes].some(isAbroad)) continue;
    const told = f.receipts.reduce(
      (a, r) => a + (out.get(r.name)?.withGoods?.float ?? 0),
      0
    );
    if (Math.abs(told - amount) <= slack) continue;
    if (!isStillThere(f, entries, account, amount, slack)) continue;
    const mine = all.map((d) => d.name);
    const items = new Set(its.map((l) => String(l.item)));
    if ([...items].some((item) => moved.has(item))) continue;
    waiting ??= await waitingFor(
      fyo,
      read,
      itemsIn(linesOf, families),
      account
    );
    const isElsewhere = waiting.some(
      (w) =>
        !mine.some((name) => w.names.has(name)) &&
        [...w.items].some((item) => items.has(item))
    );
    if (isElsewhere) continue;
    for (const [i, r] of f.receipts.entries()) {
      if (i && !out.has(r.name)) continue;
      const own = money(i ? 0 : amount);
      out.set(r.name, {
        receipt: r.name,
        date: storedCalendarDate(r.date as string) ?? '',
        party: String(r.party ?? ''),
        items: [...new Set(linesOf([r.name]).map((l) => String(l.item)))],
        documents: i
          ? []
          : [
              ...[...f.bills, ...f.notes].map((d) => ({
                schemaName: PurchaseInvoice,
                name: d.name,
              })),
              ...f.returns.map((d) => ({
                schemaName: PurchaseReceipt,
                name: d.name,
              })),
            ],
        amount: own,
        withGoods: own,
        isToCome: false,
        hasFreeBack: false,
        waitsFor: null,
      });
    }
  }
  return [...out.values()];
}
