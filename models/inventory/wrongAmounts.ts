/**
 * Receipts whose books have a supplier's bill's VAT or discount in the wrong
 * place: on the cost instead of the stock, or on goods received and not yet
 * invoiced (3389). Older versions posted some orders of documents so, and
 * what is posted stays. This only finds them.
 *
 * First in, first out. Each unit of a billed line has the same part of the
 * bill (`u`), in whatever order the documents were entered. So right is:
 *
 * - on the cost: u for each unit that is gone and hasn't come back, in the
 *   later of the bill's year and the year it left;
 * - on the stock: u for each unit still there;
 * - on 3389: u for each billed unit sent back that no debit note has.
 *
 * What the books have is what was stored: an outflow's value less its units
 * at the receipt's price, and what the bill itself put on goods gone. What a
 * bill put on goods that left in a later year is issue 301's, not named here.
 * But the stock of a place is one queue: an amount that is wrong for one
 * receipt can leave with another's units. So those with goods in the same
 * place are looked at together.
 *
 * A customer's return from a sale of units of different cost comes back at the
 * sale's average, by day (issue 312) or with all its bills. Both are worked
 * out, as below.
 *
 * At average cost a sale takes the average of all receipts. So the entries are
 * followed by day twice in one walk, the prices apart from the bills' parts:
 * a bill's part goes on what is there on its day, the rest on the cost. With
 * several receipts that isn't always the true average (issue 305), so both are
 * worked out: books equal to either aren't named, and an amount is given only
 * where both give the same.
 *
 * What can't be worked out is said, with its receipt. Read-only.
 *
 * Issue 368: which of a receipt's prices went back isn't followed here, but
 * what the documents left on 3389 is in the ledger (openAfterReturns.ts and
 * openAfterBills.ts). For
 * goods at several prices that one counts. Where it is another one, the stock
 * and the cost worked out here rest on the wrong price, so they aren't given.
 */
import type { Fyo } from 'fyo';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { fiscalYearStartOn } from 'models/fiscalYear';
import { organizationTypeOn } from 'models/organizationType';
import { ModelNameEnum } from 'models/types';
import { billsWithGoodsAway } from './billsWithGoodsAway';
import { allGoneParts } from './goneGoods';
import type { GonePart } from './goneGoods';
import { leftByDocuments } from './openAfterBills';
import { asLine } from './openAfterReturns';
import { entriesOnOpenGoods } from './wrongAmountsCorrected';
import type { LeftOpen } from './openAfterReturns';
import { receivedNotBilledAccount } from './receiptDiscount';
import { ValuationMethod } from './types';
import {
  decimalsOf,
  valuationMethodOf,
  valuedEntries,
  Valuer,
} from './valuation';
import type { ValuedEntry } from './valuation';
import {
  add,
  dayOf,
  eachOf,
  goodsKey,
  near,
  ownerOf,
  placeOf,
  settleOpen,
} from './wrongAmountsParts';
import type {
  InvoiceRead,
  Receipt,
  Right,
  WrongAmounts,
} from './wrongAmountsParts';
import { cancelledBills, postedOf, readLines } from './wrongAmountsRead';
export { hasMixedReturn } from './wrongAmountsRead';
import { putNotesRight, readNotes } from './wrongAmountsNotes';
import { walk } from './wrongAmountsWalk';
import type { Walked } from './wrongAmountsWalk';
import { enteredLate, isProvenRight, wentByLine } from './wrongAmountsProof';
import { waitingNotes } from './waitingNotes';
export type { CantTell, WrongAmounts } from './wrongAmountsParts';

const LAST_DAY = '9999-12-31';
/** The first day of the year `day`'s costs are in: a household's, January. */
export async function costYearStart(fyo: Fyo, day: string): Promise<string> {
  const at = await fiscalYearStartOn(fyo, day);
  const january = `${day.slice(0, 4)}-01-01`;
  return at < january && (await organizationTypeOn(fyo, day)) === 'household'
    ? january
    : at;
}

/**
 * The receipts with such amounts at the end of `toDate`, and those Pacioli
 * can't tell about. `gone`: `allGoneParts`, when it was read already.
 */
export async function wrongAmounts(
  fyo: Fyo,
  toDate = LAST_DAY,
  gone?: GonePart[]
): Promise<WrongAmounts[]> {
  const account = receivedNotBilledAccount(fyo);
  if (!account || !isVietnamCompany(fyo)) return [];
  const left = await leftByDocuments(fyo, toDate);
  const { read, out } = await afterBills(fyo, toDate, account, left, gone);
  // Issue 368: those with nothing on their goods, for an entry of others'.
  for (const x of left)
    if (!read.has(x.receipt) && x.withGoods && !x.withGoods.isZero())
      out.push({ ...asLine(x), isApart: true });
  await addKin(fyo, out);
  return out;
}

/** Those of the receipts with a bill that put something on goods. */
async function afterBills(
  fyo: Fyo,
  toDate: string,
  account: string,
  left: LeftOpen[],
  gone?: GonePart[]
): Promise<{ read: { has(receipt: string): boolean }; out: WrongAmounts[] }> {
  const invoices = (
    (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
      fields: [
        'name',
        'date',
        'backReference',
        'returnAgainst',
        'vatPostedTo',
        'discountPostedTo',
      ],
      filters: { submitted: true, cancelled: false },
    })) as unknown as InvoiceRead[]
  )
    .map((i) => ({ ...i, date: dayOf(i.date) }))
    .filter((i) => i.date <= toDate);
  const byName = new Map(invoices.map((i) => [i.name, i]));
  const receiptOf = (name: string) => {
    const i = byName.get(name);
    return i?.returnAgainst
      ? byName.get(i.returnAgainst)?.backReference ?? null
      : i?.backReference ?? null;
  };

  // Only receipts with a bill that put something on goods.
  const parts = (gone ?? (await allGoneParts(fyo))).filter(
    (p) => p.date <= toDate
  );
  const put = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['item', 'referenceName'],
    filters: { referenceType: ModelNameEnum.PurchaseInvoice },
  })) as { item: string; referenceName: string }[];
  const names = new Set<string>();
  const items = new Set<string>();
  for (const r of [...put, ...parts]) {
    const receipt = receiptOf(r.referenceName);
    if (!receipt) continue;
    names.add(receipt);
    items.add(r.item);
  }
  // And those of a bill that is wholly on the cost: it has neither. One of
  // v0.4.44 or earlier has no mark: some of its goods can have been away (467).
  const unmarked = await billsWithGoodsAway(fyo, toDate);
  const lines = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoiceItem, {
    fields: ['parent', 'item'],
    filters: { account },
  })) as { parent: string; item: string }[];
  for (const l of lines) {
    const bill = byName.get(l.parent);
    const receipt = receiptOf(l.parent);
    if (!bill || !receipt || bill.returnAgainst) continue;
    if (
      bill.vatPostedTo !== 'Cost' &&
      bill.discountPostedTo !== 'Goods' &&
      !unmarked.has(bill.name)
    )
      continue;
    names.add(receipt);
    items.add(l.item);
  }
  const cancelled = await cancelledBills(fyo, toDate);
  for (const [name, x] of cancelled) {
    names.add(name);
    for (const item of x.items) items.add(item);
  }
  if (!names.size) return { read: names, out: [] };

  const receipts = new Map<string, Receipt>();
  for (const name of names)
    receipts.set(name, {
      name,
      bills: [],
      notes: [],
      goods: new Map(),
      cant: null,
      cancelled: cancelled.get(name)?.bills ?? [],
      cost: new Map(),
      booked: new Map(),
      open: 0,
      moved: new Map(),
      right: { cost: new Map(), stock: new Map() },
      whole: { cost: new Map(), stock: new Map() },
      rightOpen: 0,
      rows: 0,
    });
  for (const i of invoices) {
    const r = receipts.get(receiptOf(i.name) ?? '');
    if (!r) continue;
    if (i.returnAgainst) r.notes.push({ name: i.name, date: i.date });
    else r.bills.push(i.name);
  }
  const average = valuationMethodOf(fyo) === ValuationMethod.MovingAverage;

  const years = new Map<string, string>();
  const yearOf = async (day: string) => {
    let at = years.get(day);
    if (!at) {
      at = await costYearStart(fyo, day);
      years.set(day, at);
    }
    return at;
  };
  const later = async (a: string, b: string) => {
    const [x, y] = [await yearOf(a), await yearOf(b)];
    return x > y ? x : y;
  };

  const stock = new Valuer(fyo);
  const entries = (await valuedEntries(fyo, toDate, [...items], stock)).filter(
    (e) => items.has(e.item)
  );
  await readLines(fyo, receipts, items, byName, yearOf, average);
  await readNotes(fyo, receipts, entries, toDate, yearOf);
  const told = new Set(left.map((x) => x.receipt));
  // Issue 467: an entry that corrects a bill on its goods is a part of it.
  const correcting = (await entriesOnOpenGoods(fyo, toDate)).filter(
    (e) => e.corrects
  );
  const walked = await walk(
    fyo,
    entries,
    receipts,
    later,
    average,
    told,
    new Map(correcting.map((e) => [e.name, e.corrects!]))
  );

  // What the bills and notes put on goods gone, where those left.
  const cost = String(fyo.singles.InventorySettings?.costOfGoodsSold ?? '');
  const followed = new Map<string, Map<string, number>>();
  // Issue 377: of what a goods return put there, the walk has what came off
  // the stock. The rest is shared as the return's whole amount is.
  const besideOf = (p: GonePart) =>
    JSON.stringify([p.referenceName, goodsKey(p.item, p.batch)]);
  const onGone = new Map<string, number>();
  for (const p of parts)
    if (p.sentBack) add(onGone, besideOf(p), p.amount.float);
  for (const p of parts) {
    const r = receipts.get(p.sentBack ?? receiptOf(p.referenceName) ?? '');
    if (!r) continue;
    r.rows++;
    let amount = p.amount.float;
    if (p.sentBack) {
      const beside = besideOf(p);
      const counted = walked.rests.get(beside) ?? 0;
      const whole = onGone.get(beside)!;
      if (whole) amount -= (counted * amount) / whole;
      if (Math.abs(amount) < 1e-6) continue;
    }
    // Issue 346: a goods return took it off 3389.
    if (p.sentBack) r.open -= amount;
    const { went } = p.out;
    const isMoved = (key: string) =>
      r.moved.set(
        key,
        (r.moved.get(key) ?? new Set<string>()).add(p.referenceName)
      );
    const [from, left] = [await yearOf(p.date), await yearOf(p.out.date)];
    const to = typeof went === 'string' ? cost : went.account;
    const its = followed.get(p.referenceName) ?? new Map<string, number>();
    followed.set(p.referenceName, its);
    if (went === 'made') r.cant ??= 'made';
    else add(its, to, amount);
    // Issue 301's: as if it were moved to the year the goods left in.
    if (p.out.date > toDate) {
      const { item, batch } = p;
      const place = placeOf({ item, location: p.out.location, batch });
      add(r.booked, place, amount);
      isMoved(place);
      continue;
    }
    // It is in the return's own year, for goods of an earlier one too.
    const billed = r.goods.get(goodsKey(p.item, p.batch))?.lines ?? [];
    const years = [left, ...billed.map((l) => l.year)].sort();
    if (p.sentBack && !average) {
      add(r.cost, `${to}\u0000${years[years.length - 1]}`, amount);
      continue;
    }
    if (left > from) isMoved(`${to}\u0000${left}`);
    add(r.cost, `${to}\u0000${left > from ? left : from}`, amount);
  }
  await postedOf(fyo, receipts, account, followed, byName, yearOf);
  // Of those that correct a bill, the walk has what they put on the stock.
  const entered = new Map<string, number>();
  for (const e of correcting) {
    const r = receipts.get(receiptOf(e.corrects!) ?? '');
    if (!r) continue;
    r.rows++;
    add(entered, r.name, e.net.get(account) ?? 0);
    r.open += e.net.get(account) ?? 0;
    const year = await yearOf(e.date);
    for (const a of e.costs) add(r.cost, `${a}\u0000${year}`, e.net.get(a)!);
  }
  let owed: Set<string> | undefined;
  for (const r of receipts.values()) {
    rightOf(r, average ? null : walked);
    putNotesRight(r, walked, average);
    const isByLine = wentByLine(r.name, entries);
    const late = await enteredLate(fyo, r, entries, byName);
    if (late.size) {
      // As Month end's own list of missing notes has it.
      owed ??= new Set(
        (await waitingNotes(fyo, toDate)).backs.map((b) => b.name)
      );
      r.waitsForNote = [...late].some((e) => owed!.has(e.referenceName));
      if (!r.waitsForNote) r.replaced = partOfReplaced(r, late);
    }
    if (!isByLine && !r.cant && !late.size) continue;
    r.isRight = await isProvenRight(
      fyo,
      r,
      entries,
      stock,
      account,
      toDate,
      late
    );
    if (!r.isRight && (isByLine || r.cant)) r.cant ??= 'returned';
  }
  const out = result(fyo, receipts, walked, average, account, left, entered);
  return { read: receipts, out };
}

/**
 * The other receipts of the same goods, where some that have several prices
 * went back. Elsewhere an entry for another receipt is for that one (366).
 */
async function addKin(fyo: Fyo, lines: WrongAmounts[]): Promise<void> {
  const its = lines.filter((l) => l.open.length && l.byDocuments.length);
  if (!its.length) return;
  const read = async (filters: Record<string, unknown>) =>
    (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceiptItem, {
      fields: ['parent', 'item'],
      filters: filters as Record<string, string>,
    })) as { parent: string; item: string }[];
  const own = await read({ parent: ['in', its.flatMap((l) => l.receipts)] });
  const all = await read({
    item: ['in', [...new Set(own.map((r) => r.item))]],
  });
  const having = new Map<string, Set<string>>();
  for (const { item, parent } of all)
    having.set(item, (having.get(item) ?? new Set<string>()).add(parent));
  const itemsOf = new Map<string, Set<string>>();
  for (const { item, parent } of own)
    itemsOf.set(parent, (itemsOf.get(parent) ?? new Set<string>()).add(item));
  for (const l of its) {
    const kin = l.receipts.flatMap((r) =>
      [...(itemsOf.get(r) ?? [])].flatMap((i) => [...having.get(i)!])
    );
    l.kin = [...new Set(kin)].filter((r) => !l.receipts.includes(r));
  }
}

/**
 * Issue 337: whether two bills for the same goods have another VAT or discount
 * per unit. A bill goes by the units it is for, so at average cost these don't
 * come out even when some were sold before the second. By what it can come to
 * for the goods, more than rounding: a small part of many cheap ones counts.
 */
function hasUnevenBills(r: Receipt, least: number): boolean {
  return [...r.goods.values()].some((g) => {
    const by = new Map<string, { units: number; up: number }>();
    for (const p of g.lines.flatMap((l) => l.puts)) {
      const at = by.get(p.bill) ?? { units: 0, up: 0 };
      by.set(p.bill, { units: at.units + p.units, up: at.up + p.up });
    }
    const [first, ...others] = [...by.values()];
    return others.some(
      (x) =>
        Math.abs(x.up / x.units - first.up / first.units) *
          Math.min(x.units, first.units) >
        least * (g.lines.length + 1)
    );
  });
}

/**
 * What is right, first in, first out. At average cost (`walked` null) the walk
 * did it but for 3389.
 */
function rightOf(r: Receipt, walked: Walked | null): void {
  const perUnit = (goods: string, line: number) => {
    const l = r.goods.get(goods)?.lines[line];
    return l?.billed ? l.up / l.billed : 0;
  };
  for (const [key, g] of r.goods) {
    const units = g.lines.reduce((a, l) => a + l.units, 0);
    const billed = g.lines.reduce((a, l) => a + l.billed, 0);
    const up = g.lines.reduce((a, l) => a + l.up, 0);
    if (!up) continue;
    const unbilled = near(units - billed);
    if (!g.notesRead && (unbilled < 0 || unbilled > g.sent))
      r.cant ??= 'partlyBilled';
    if (
      walked &&
      g.lines.length > 1 &&
      (unbilled || g.sent || g.notes.length)
    ) {
      const each = new Set(g.lines.map((_, i) => near(perUnit(key, i))));
      if (each.size > 1) r.cant ??= 'lines';
    }
    if (g.notesRead) continue;
    const noted = near(g.noted.back + g.noted.here);
    r.rightOpen +=
      near(g.sent - unbilled - noted) * (walked ? perUnit(key, 0) : eachOf(g));
  }
  if (!walked) return;
  for (const x of walked.gone) {
    if (x.receipt !== r.name) continue;
    const each = x.up ?? perUnit(x.goods, x.line);
    const whole = x.whole ?? each;
    if (x.account === null) {
      // Above, each unit of its own at its line's part.
      r.rightOpen += x.units * (each - (x.owned ? 0 : perUnit(x.goods, 0)));
      continue;
    }
    const l = r.goods.get(x.goods)?.lines[x.line];
    const year = l && l.year > x.year ? l.year : x.year;
    add(r.right.cost, `${x.account}\u0000${year}`, x.units * each);
    add(r.whole.cost, `${x.account}\u0000${year}`, x.units * whole);
  }
  for (const { place, piece } of walked.left) {
    if (ownerOf(piece) !== r.name) continue;
    const [item, , batch] = place.split('\u0000');
    const up = piece.up ?? perUnit(goodsKey(item, batch), piece.line);
    for (const [to, each] of [
      [r.right.stock, up],
      [r.whole.stock, piece.whole ?? up],
    ] as const) {
      const was = to.get(place) ?? { units: 0, base: 0, amount: 0 };
      to.set(place, {
        units: near(was.units + piece.units),
        base: was.base + piece.units * piece.price,
        amount: was.amount + piece.units * each,
      });
    }
  }
}

/** What the bills put on goods in `late` that no debit note took. */
function partOfReplaced(r: Receipt, late: Set<ValuedEntry>): number {
  let part = 0;
  for (const [key, g] of r.goods) {
    const units = [...late]
      .filter((e) => goodsKey(e.item, e.batch) === key)
      .reduce((a, e) => a - e.quantity, 0);
    const noted = g.notes.reduce((a, n) => a + n.units, 0);
    part += Math.min(units, Math.max(0, near(g.sent - noted))) * eachOf(g);
  }
  return part;
}

function result(
  fyo: Fyo,
  receipts: Map<string, Receipt>,
  walked: Walked,
  average: boolean,
  account: string,
  left: LeftOpen[],
  entered: Map<string, number>
): WrongAmounts[] {
  const decimals = decimalsOf(fyo);
  const money = (n: number) => fyo.pesa(n.toFixed(decimals));
  const least = 10 ** -decimals;
  // Receipts whose parts can't be told apart are one line.
  const group = new Map([...receipts.keys()].map((n) => [n, n]));
  const root = (n: string): string => {
    const g = group.get(n)!;
    return g === n ? n : root(g);
  };
  const join = (names: string[]) => {
    for (const n of names)
      if (root(n) !== root(names[0])) group.set(root(n), root(names[0]));
  };
  walked.joint.forEach(join);
  const slackOf = (mine: Receipt[]) =>
    least * (mine.reduce((a, r) => a + r.rows, 0) + 1);
  // All that is in a place, of other receipts too: it goes out as one queue.
  const places = new Map<string, { units: number; base: number }>();
  if (!average) {
    for (const { place, piece } of walked.left) {
      const at = places.get(place) ?? { units: 0, base: 0 };
      places.set(place, {
        units: near(at.units + piece.units),
        base: at.base + piece.units * piece.price,
      });
    }
    joinPlaces(receipts, walked, join, root, slackOf);
  }
  const years = new Map<string, Set<string>>();
  for (const r of receipts.values())
    years.set(
      r.name,
      new Set([...r.goods.values()].flatMap((g) => g.lines.map((l) => l.year)))
    );
  for (const x of walked.gone) years.get(x.receipt)?.add(x.year);
  const there = new Set(
    walked.left.flatMap((x) => [x.piece.receipt, ownerOf(x.piece)])
  );
  /** What is right for all that is in a place, by unit cost. */
  const lotsAt = (place: string, right: number) => {
    const lots: { units: number; each: number }[] = [];
    for (const x of walked.left) {
      if (x.place !== place) continue;
      const { piece } = x;
      const [item, , batch] = place.split('\u0000');
      const l = receipts.get(piece.receipt)?.goods.get(goodsKey(item, batch));
      const its = l?.lines[piece.line];
      const each =
        piece.price + (piece.up ?? (its?.billed ? its.up / its.billed : 0));
      const last = lots[lots.length - 1];
      if (last && Math.abs(last.each - each) * piece.units <= least)
        last.units = near(last.units + piece.units);
      else lots.push({ units: piece.units, each });
    }
    if (lots.length < 2) return [];
    // The last one has what rounding leaves, so that they make the sum.
    let rest = fyo.pesa(right.toFixed(decimals));
    return lots.map(({ units, each }, i) => {
      const its = i === lots.length - 1 ? rest : money(units * each);
      rest = rest.sub(its);
      return { units, right: its };
    });
  };
  const said = new Map(left.map((x) => [x.receipt, x]));
  const saidOf = (r: string) => {
    const n = said.get(r)?.amount?.float;
    return n === undefined ? n : n + (entered.get(r) ?? 0);
  };
  /** `names` of a line by themselves; `isUnchecked`: only what is on 3389. */
  const partOf = (
    line: WrongAmounts,
    names: string[],
    more: Partial<WrongAmounts>
  ): WrongAmounts[] => {
    if (!names.length) return [];
    const mine = names.map((n) => receipts.get(n)!);
    const its = names.flatMap((n) => said.get(n) ?? []).map(asLine);
    return [
      {
        ...line,
        receipts: names,
        documents: mine
          .flatMap((r) => [...r.bills, ...r.notes.map((n) => n.name)])
          .sort(),
        cancelled: line.cancelled.filter((c) =>
          mine.some((r) => r.cancelled.includes(c))
        ),
        unbilled: line.unbilled.filter((n) => names.includes(n)),
        years: line.years.filter((y) =>
          names.some((n) => years.get(n)!.has(y))
        ),
        left: names.some((n) => there.has(n)),
        returns: its.flatMap((x) => x.returns),
        papersOf: line.papersOf
          .filter((p) => names.includes(p.receipt))
          .map(({ receipt, documents }) => ({
            receipt,
            documents: [
              ...documents,
              ...(said.has(receipt) ? asLine(said.get(receipt)!).returns : []),
            ],
          })),
        hasFreeBack: its.some((x) => x.hasFreeBack),
        byDocuments: names.filter((n) => saidOf(n) !== undefined),
        ...more,
      },
    ];
  };
  /** With nothing worked out, the documents still say what is on 3389. */
  const cantLines = (line: WrongAmounts): WrongAmounts[] => {
    const known = line.receipts.filter((n) => saidOf(n) !== undefined);
    if (!known.length) return [line];
    const rest = line.receipts.filter((n) => !known.includes(n));
    const open = known.flatMap((n) => asLine(said.get(n)!).open);
    return [
      ...partOf(line, known, { cant: null, isUnchecked: true, open }),
      ...partOf(line, rest, {}),
    ];
  };
  /** `open`: what is on 3389 where the documents say it. */
  const agreedLines = (
    line: WrongAmounts,
    walkedOpen: Map<string, number>,
    open: Map<string, number>,
    slack: number
  ): WrongAmounts[] => {
    if (!line.receipts.some((n) => said.has(n))) return [line];
    const waits = line.receipts.filter((n) => said.get(n)?.amount === null);
    const rest = line.receipts.filter((n) => !waits.includes(n));
    const isAgreed =
      !waits.length &&
      rest.every((n) => Math.abs(walkedOpen.get(n)! - open.get(n)!) <= slack);
    if (isAgreed) return partOf(line, rest, {});
    const none = { cost: [], stock: [], moved: [] };
    const its = rest.flatMap((receipt) => {
      const n = open.get(receipt)! - (entered.get(receipt) ?? 0);
      return Math.abs(n) > slack ? [{ receipt, amount: money(n) }] : [];
    });
    return [
      ...partOf(line, waits, { ...none, open: [], cant: 'waits' }),
      ...partOf(line, rest, { ...none, open: its, isUnchecked: true }),
    ];
  };
  const held = left.flatMap(({ receipt, items, amount, waitsFor }) =>
    !amount && waitsFor ? [{ receipt, items, missing: waitsFor }] : []
  );
  /**
   * While another receipt of the same goods had some sent back and waits for a
   * document, an amount that no document says can be that one's.
   */
  const withoutHeld = (line: WrongAmounts): WrongAmounts[] => {
    const unsure = line.receipts.filter((n) => !line.byDocuments.includes(n));
    if (line.cant || !line.open.some((o) => unsure.includes(o.receipt)))
      return [line];
    const has = (item: string) =>
      unsure.some((n) =>
        [...receipts.get(n)!.goods.values()].some((g) => g.item === item)
      );
    const waitsFor = held
      .filter((x) => !unsure.includes(x.receipt) && x.items.some(has))
      .map(({ receipt, missing }) => ({ receipt, missing }));
    if (!waitsFor.length) return [line];
    const none = { cost: [], stock: [], moved: [] };
    const open = line.open.flatMap((o) => {
      const own = line.isUnchecked ? 0 : entered.get(o.receipt) ?? 0;
      const amount = o.amount.float - own;
      if (unsure.includes(o.receipt) || Math.abs(amount) <= least) return [];
      return [{ ...o, amount: money(amount) }];
    });
    return [
      ...partOf(line, unsure, { ...none, open: [], cant: 'waits', waitsFor }),
      ...partOf(line, line.byDocuments, { ...none, open, isUnchecked: true }),
    ];
  };
  const out: WrongAmounts[] = [];
  for (const top of receipts.keys()) {
    if (root(top) !== top) continue;
    const mine = [...receipts.values()].filter((r) => root(r.name) === top);
    const slack = slackOf(mine);
    const line: WrongAmounts = {
      receipts: mine.map((r) => r.name).sort(),
      documents: mine
        .flatMap((r) => [...r.bills, ...r.notes.map((n) => n.name)])
        .sort(),
      cancelled: mine
        .filter((r) => !r.bills.length)
        .flatMap((r) => r.cancelled)
        .sort(),
      unbilled: mine
        .filter((r) => !r.bills.length && r.cancelled.length)
        .map((r) => r.name)
        .sort(),
      cost: [],
      stock: [],
      open: [],
      moved: [],
      cant: mine.find((r) => r.cant)?.cant ?? null,
      years: [...new Set(mine.flatMap((r) => [...years.get(r.name)!]))]
        .filter(Boolean)
        .sort(),
      left: mine.some((r) => there.has(r.name)),
      byDocuments: [],
      papersOf: mine.map((r) => ({
        receipt: r.name,
        documents: [...r.bills, ...r.notes.map((n) => n.name)],
      })),
      returns: [],
      isUnchecked: false,
      hasFreeBack: false,
      waitsFor: [],
      kin: [],
      isApart: false,
    };
    if (mine.every((r) => r.isRight)) continue;
    // Beside one that is right, the walk's amounts aren't for all of them.
    if (mine.some((r) => r.isRight)) line.cant ??= 'returned';
    if (line.cant) {
      out.push(...cantLines(line));
      continue;
    }
    const byDay = offBy(mine, (r) => r.right, slack, account);
    if (Math.abs(byDay.sum) > slack) {
      out.push(...cantLines({ ...line, cant: 'unclear' }));
      continue;
    }
    const isUneven = average && mine.some((r) => hasUnevenBills(r, least));
    if (byDay.isRight && !isUneven) continue;
    const whole = offBy(mine, (r) => r.whole, slack, account);
    if (whole.isRight) continue;
    // What is off can be what the debit note puts right: an entry for it would
    // be wrong once that is in.
    const late = mine.filter((r) => r.waitsForNote).map((r) => r.name);
    if (late.length) {
      const none = { cost: [], stock: [], moved: [], open: [] };
      const others = line.receipts.filter((n) => !late.includes(n));
      const waitsFor = late.map((receipt) => ({
        receipt,
        missing: 'note' as const,
      }));
      out.push(
        ...partOf(line, late, { ...none, cant: 'waits' }),
        ...partOf(line, others, { ...none, cant: 'waits', waitsFor })
      );
      continue;
    }
    // Others came for them, so the bill's part belongs to the goods: no entry.
    if (mine.some((r) => r.replaced !== undefined)) {
      const isAll = mine.every(
        (r) =>
          Math.abs((whole.open.get(r.name) ?? 0) + (r.replaced ?? 0)) <= slack
      );
      if (!isAll) {
        out.push(...cantLines({ ...line, cant: 'unclear' }));
        continue;
      }
      line.isReplaced = true;
    }
    // First in, first out, both are right (issue 344): the amounts say the way
    // to what a new return posts. Not after a cancelled bill, whose part a
    // sale can still have.
    const isEither =
      !average && !mine.some((r) => r.isUnsure || r.cancelled.length);
    if (
      byDay.isRight ||
      Math.abs(whole.sum) > slack ||
      !(isEither || isSame(byDay, whole, slack))
    ) {
      out.push(...cantLines({ ...line, cant: 'twoAverages' }));
      continue;
    }
    for (const [k, n] of byDay.cost) {
      const [account, yearStart] = k.split('\u0000');
      if (Math.abs(n) <= slack) continue;
      line.cost.push({ account, yearStart, amount: money(n) });
      movedTo(line, mine, k, yearStart);
    }
    for (const [k, x] of byDay.stock) {
      if (Math.abs(x.has - x.amount) <= slack) continue;
      const [item, location, batch] = k.split('\u0000');
      const { units, base } = average ? x : places.get(k) ?? x;
      line.stock.push({
        item,
        location,
        batch,
        units,
        booked: money(base + x.has),
        right: money(base + x.amount),
        lots: average ? [] : lotsAt(k, base + x.amount),
      });
      movedTo(line, mine, k, null);
    }
    for (const [receipt, n] of byDay.open)
      if (Math.abs(n) > slack) line.open.push({ receipt, amount: money(n) });
    const { open } = offBy(mine, (r) => r.right, slack, account, saidOf);
    out.push(...agreedLines(line, byDay.open, open, slack));
  }
  return out.flatMap(withoutHeld);
}

/**
 * First in, first out: receipts with goods in a place, or an amount left
 * behind there, when the amount of any of them is wrong there.
 */
function joinPlaces(
  receipts: Map<string, Receipt>,
  walked: Walked,
  join: (names: string[]) => void,
  root: (name: string) => string,
  slackOf: (mine: Receipt[]) => number
): void {
  const at = new Map<string, Set<string>>();
  const put = (place: string, name: string) =>
    at.set(place, (at.get(place) ?? new Set<string>()).add(name));
  for (const { place, piece } of walked.left)
    if (receipts.has(ownerOf(piece))) put(place, ownerOf(piece));
  const groups = new Map<string, Receipt[]>();
  for (const r of receipts.values())
    groups.set(root(r.name), [...(groups.get(root(r.name)) ?? []), r]);
  const wrong = new Set<string>();
  for (const mine of groups.values()) {
    const slack = slackOf(mine);
    for (const [place, x] of offBy(mine, (r) => r.right, slack, null).stock) {
      if (Math.abs(x.has - x.amount) <= slack) continue;
      put(place, mine[0].name);
      if (!mine.some((r) => r.cant || r.isRight)) wrong.add(place);
    }
  }
  for (const place of wrong) join([...at.get(place)!]);
}

/** The bills whose part an amount of `line` counts as moved. */
function movedTo(
  line: WrongAmounts,
  mine: Receipt[],
  key: string,
  yearStart: string | null
): void {
  for (const r of mine)
    for (const document of r.moved.get(key) ?? [])
      line.moved.push({ document, yearStart });
}

interface Off {
  cost: Map<string, number>;
  stock: Map<
    string,
    { units: number; base: number; amount: number; has: number }
  >;
  open: Map<string, number>;
  sum: number;
  isRight: boolean;
}

/**
 * Issue 357: what goods that went out and in with 3389 as the other account
 * put there is part of what is open on it, not a cost. The goods don't say of
 * which receipt they are: when 3389 is right in all, nothing is open. If not,
 * it goes first against what is open the other way round, the rest on the
 * first receipt.
 */
function foldOpen(
  cost: Map<string, number>,
  open: Map<string, number>,
  account: string,
  slack: number
): void {
  let rest = 0;
  for (const [k, n] of [...cost]) {
    if (k.split('\u0000')[0] !== account) continue;
    rest += n;
    cost.delete(k);
  }
  if (!rest) return;
  rest = settleOpen(open, rest, slack);
  const [first] = open.keys();
  if (rest) add(open, first, rest);
}

/**
 * Booked less what is right, for these receipts together. `account`: 3389,
 * null where only the stock is asked. `saidOf`: what counts on 3389 instead.
 */
function offBy(
  receipts: Receipt[],
  rightOf: (r: Receipt) => Right,
  slack: number,
  account: string | null,
  saidOf: (receipt: string) => number | undefined = () => undefined
): Off {
  const cost = new Map<string, number>();
  const stock: Off['stock'] = new Map();
  const open = new Map<string, number>();
  for (const r of receipts) {
    const right = rightOf(r);
    for (const [k, n] of r.cost) add(cost, k, n);
    for (const [k, n] of right.cost) add(cost, k, -n);
    for (const k of new Set([...r.booked.keys(), ...right.stock.keys()])) {
      const at = stock.get(k) ?? { units: 0, base: 0, amount: 0, has: 0 };
      const x = right.stock.get(k) ?? { units: 0, base: 0, amount: 0 };
      stock.set(k, {
        units: near(at.units + x.units),
        base: at.base + x.base,
        amount: at.amount + x.amount,
        has: at.has + (r.booked.get(k) ?? 0),
      });
    }
    open.set(r.name, saidOf(r.name) ?? r.open - r.rightOpen);
  }
  if (account) foldOpen(cost, open, account, slack);
  const all = [
    ...cost.values(),
    ...[...stock.values()].map((x) => x.has - x.amount),
    ...open.values(),
  ];
  return {
    cost,
    stock,
    open,
    sum: all.reduce((a, n) => a + n, 0),
    isRight: all.every((n) => Math.abs(n) <= slack),
  };
}

function isSame(a: Off, b: Off, slack: number): boolean {
  const near = (x = 0, y = 0) => Math.abs(x - y) <= slack;
  const keys = new Set([...a.cost.keys(), ...b.cost.keys()]);
  return (
    [...keys].every((k) => near(a.cost.get(k), b.cost.get(k))) &&
    [...a.stock].every(([k, x]) => near(x.amount, b.stock.get(k)?.amount))
  );
}
