/**
 * Follows every unit of the receipts through the stock, by day, for
 * wrongAmounts.ts: which are gone and where to, and what is left. Read-only.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { SHORT } from './quantities';
import { allBilled, billedFrom } from './returnedShare';
import type { BilledTimes } from './returnedShare';
import { MovementTypeEnum } from './types';
import { isAverageRest } from './stockOrder';
import { decimalsOf, sourceOf } from './valuation';
import type { ValuedEntry } from './valuation';
import { movementsOf } from './wrongAmountsMoves';
import {
  add,
  eachOf,
  goodsKey,
  isEarlier,
  near,
  ownerOf,
  placeOf,
  priceOf,
  take,
  unitsOf,
} from './wrongAmountsParts';
import type {
  CantTell,
  Goods,
  Line,
  Piece,
  Put,
  Receipt,
} from './wrongAmountsParts';

export interface Walked {
  /** Units gone (less than 0: come back), by receipt, goods and line. */
  gone: {
    receipt: string;
    goods: string;
    line: number;
    units: number;
    up?: number;
    whole?: number;
    /** Another receipt's units (`owner`). */
    owned: boolean;
    /** Null: back to the supplier. */
    account: string | null;
    year: string;
    /** Units that a debit note took off the cost. */
    credit?: boolean;
  }[];
  /** Units there at the end. */
  left: { place: string; piece: Piece }[];
  joint: string[][];
  /** At average cost: what is right on the cost, by the goods it is for. */
  costs: {
    kind: 'right' | 'whole';
    goods: string;
    account: string;
    year: string;
    amount: number;
  }[];
  /**
   * Issue 377: at average cost, what a goods return took from the stock beside
   * its units' price, by the return and its goods: not off 3389.
   */
  rests: Map<string, number>;
}

interface Sale {
  entry: ValuedEntry;
  pieces: Piece[];
  /** At average cost: what it took from the pool. */
  took: Pool;
  /** And what a bill or a goods return put on it since, by receipt. */
  since: Map<string, Since>;
  /** Issue 344: of all that, what its returns haven't taken; and their units. */
  put: Since;
  back: number;
}

/** By day (`right`), and the true amount by year (`whole`). */
interface Since {
  right: number;
  whole: Map<string, number>;
}

/** At average cost: a place's units, their price and the bills' part. */
interface Pool {
  units: number;
  base: number;
  /** As this version posts by day: a bill's part from the bill's day on. */
  up: number;
  /** The true average: from the receipt on. By the bill's year. */
  whole: Map<string, number>;
  /** When the last entry that can change the average was posted. */
  latest: number;
}
/** Issue 346: what units that no bill was for had on them. */
interface Carried {
  g: Goods;
  up: number;
  whole: Map<string, number>;
}
/** Issue 337: at average cost a bill's lines for the same goods are one. */
const byBill = (puts: Put[]): Put[] => {
  const out = new Map<string, Put>();
  for (const p of puts) {
    const at = out.get(p.bill);
    if (!at) out.set(p.bill, { ...p });
    else {
      at.units = near(at.units + p.units);
      at.up += p.up;
    }
  }
  return [...out.values()];
};
const lineKey = (receipt: string, goods: string, line: number) =>
  JSON.stringify([receipt, goods, line]);
/** The bills of its lines. */
const billsOf = (g: Goods) =>
  new Set(g.lines.flatMap((l) => l.puts.map((p) => p.bill)));
/**
 * Issue 424: a bill's units go on the first line at their price, also more than
 * it has: one line of a bill can be for several of the receipt. Those at one
 * price then have the same part of it on each unit.
 */
function shared(g: Goods): Line[] {
  const isFull = (l: Line) => Math.abs(l.billed - l.units) < 1e-6;
  return g.lines.map((l) => {
    const same = g.lines.filter((x) => x.price === l.price);
    if (same.every(isFull)) return l;
    const sum = (of: (x: Line) => number) =>
      same.reduce((a, x) => a + of(x), 0);
    const share = l.units / sum((x) => x.units);
    const billed = Math.round(sum((x) => x.billed) * share * 1e6) / 1e6;
    return { ...l, billed, up: sum((x) => x.up) * share };
  });
}
/** Several bills for all of it, and none went back: they're on it evenly. */
const isSpread = (g: Goods): boolean =>
  billsOf(g).size > 1 &&
  !g.sent &&
  !g.notes.length &&
  !g.again.length &&
  shared(g).every((l) => l.billed === l.units);
const emptyPool = (): Pool => ({
  units: 0,
  base: 0,
  up: 0,
  whole: new Map(),
  latest: 0,
});
const partOf = (m: Map<string, number>, part: number) =>
  new Map([...m].map(([k, n]) => [k, n * part]));
const addPool = (p: Pool, x: Pool, part = 1) => {
  const same =
    p.units && Math.abs(p.base / p.units - x.base / x.units) < 1e-6 * p.base;
  if (!same) p.latest = Math.max(p.latest, x.latest);
  p.units = near(p.units + x.units * part);
  p.base += x.base * part;
  p.up += x.up * part;
  for (const [year, n] of x.whole) add(p.whole, year, n * part);
};

/** Follows every unit of the receipts through the stock, by day. */
export async function walk(
  fyo: Fyo,
  entries: ValuedEntry[],
  receipts: Map<string, Receipt>,
  later: (a: string, b: string) => Promise<string>,
  average: boolean,
  /** Receipts whose own documents say what their goods returns left. */
  told: Set<string> = new Set(),
  /** Issue 467: the bill of each entry that counts as a part of one. */
  corrects: Map<string, string> = new Map()
): Promise<Walked> {
  const out: Walked = {
    gone: [],
    left: [],
    joint: [],
    costs: [],
    rests: new Map(),
  };
  const { rests: tookBeside } = out;
  const at = new Map<string, Piece[]>();
  const came = new Map<string, number>();
  /** Issue 424: where each line of a receipt's goods came in. */
  const cameTo = new Map<string, string>();
  const carried = new Map<string, Piece[]>();
  const sold = new Map<string, Piece[]>();
  const sales = new Map<string, Sale>();
  const billed: BilledTimes = new Map();
  const against = new Map(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Shipment, {
        fields: ['name', 'returnAgainst'],
        filters: { submitted: true, cancelled: false },
      })) as { name: string; returnAgainst: string | null }[]
    ).map((s) => [s.name, s.returnAgainst])
  );
  /** Each goods return, with the receipt it returns. */
  const returned = new Map(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceipt, {
        fields: ['name', 'returnAgainst'],
        filters: {
          submitted: true,
          cancelled: false,
          returnAgainst: ['!=', ''],
        },
      })) as { name: string; returnAgainst: string | null }[]
    ).map((r) => [r.name, r.returnAgainst])
  );
  const movements = await movementsOf(fyo, entries);
  const cost = String(fyo.singles.InventorySettings?.costOfGoodsSold ?? '');
  const cant = (pieces: Piece[], why: CantTell) => {
    for (const p of pieces) {
      const r = receipts.get(p.receipt);
      if (r) r.cant ??= why;
    }
  };
  // Units taken out and brought back on one day, on one account: an accountant
  // gives them another value so. They stay, at what they came back at.
  const back = new Map<string, number>();
  const kept = new Map<string, Piece[]>();
  const pairOf = (e: ValuedEntry, account: string | undefined) =>
    JSON.stringify([e.date, placeOf(e), account]);
  for (const e of entries) {
    const m = movements.get(e.referenceName);
    if (e.quantity > 0 && m?.type === MovementTypeEnum.MaterialReceipt)
      add(back, pairOf(e, m.accounts.get(e.name)), e.quantity);
  }
  const pools = new Map<string, Pool>();
  /** At average cost: of what is right on the cost, each goods' part. */
  const costs = {
    right: new Map<string, number>(),
    whole: new Map<string, number>(),
  };
  const rows = average ? entries : asOneRow(entries, movements);
  const poolAt = (place: string) => {
    const p = pools.get(place) ?? emptyPool();
    pools.set(place, p);
    return p;
  };
  const moving = new Map<string, Pool>();
  // Bills and debit notes among the entries, by day.
  const papers = [...receipts.values()]
    .flatMap((r) =>
      [...r.goods].flatMap(([goods, g]) => [
        ...g.notes.map((n) => ({ ...n, up: 0, isNote: true, r, goods, g })),
        ...g.again.map((x) => ({
          ...x,
          isNote: false,
          isAgain: true,
          r,
          goods,
          g,
        })),
        ...(average
          ? byBill(g.lines.flatMap((l) => l.puts)).map((x) => ({
              ...x,
              isNote: false,
              r,
              goods,
              g,
            }))
          : []),
      ])
    )
    .sort((a, b) => (isEarlier(a, b) ? -1 : 1));
  type Paper = typeof papers[number];
  const turn = (x: Paper) =>
    x.g.notesRead && (x.isNote || 'isAgain' in x)
      ? undefined
      : x.isNote
      ? credit(x)
      : 'isAgain' in x
      ? again(x)
      : put(x as Paper & Put);
  // Issue 404: each after its goods return, which can come behind it.
  let rests: ValuedEntry[] = [];
  const endRests = async () => {
    for (const x of rests) await restWent(x);
    rests = [];
  };
  for (const e of rows) {
    if (
      rests.some(
        (x) =>
          x.referenceName !== e.referenceName ||
          x.referenceType !== e.referenceType
      )
    )
      await endRests();
    if (!e.quantity && isAverageRest(e.lots)) {
      rests.push(e);
      continue;
    }
    while (papers.length && isEarlier(papers[0], e))
      await turn(papers.shift()!);
    const place = placeOf(e);
    const goods = goodsKey(e.item, e.batch);
    const source = sourceOf(e.referenceType, e.referenceName);
    const here = at.get(place) ?? [];
    at.set(place, here);
    const value = e.value.float;
    if (!e.quantity) {
      // Issue 346: a goods return's too, which takes it off 3389.
      const sentBack = e.referenceType === ModelNameEnum.PurchaseReceipt;
      const isEntry = e.referenceType === ModelNameEnum.JournalEntry;
      const by = isEntry ? corrects.get(e.referenceName) : e.referenceName;
      const isBills =
        isEntry || e.referenceType === ModelNameEnum.PurchaseInvoice;
      if (!by || !(sentBack || isBills)) continue;
      const bill = [...receipts.values()].find((r) =>
        sentBack
          ? r.name === returned.get(e.referenceName)
          : r.bills.includes(by) || r.notes.some((n) => n.name === by)
      );
      if (!bill) continue;
      add(bill.booked, place, value);
      if (sentBack) bill.open -= value;
      bill.rows++;
      continue;
    }
    const movement =
      e.referenceType === ModelNameEnum.StockMovement
        ? movements.get(e.referenceName)
        : undefined;
    if (e.quantity > 0) {
      if (e.referenceType === ModelNameEnum.PurchaseReceipt) {
        const r = receipts.get(e.referenceName);
        // By units: a line with serial numbers has a row for each.
        const k = `${e.referenceName}\u0000${goods}`;
        let line = 0;
        let before = came.get(k) ?? 0;
        const lines = r?.goods.get(goods)?.lines ?? [];
        add(came, k, e.quantity);
        while (line < lines.length - 1 && before >= lines[line].units)
          before = near(before - lines[line++].units);
        here.push({
          receipt: e.referenceName,
          line,
          source,
          units: e.quantity,
          price: value / e.quantity,
        });
        cameTo.set(lineKey(e.referenceName, goods, line), place);
        comesIn(e, value, lines[line]);
        continue;
      }
      if (e.referenceType === ModelNameEnum.Shipment) {
        const from = sold.get(
          `${against.get(e.referenceName) ?? ''}\u0000${place}`
        );
        const back: Piece[] = [];
        let short = e.quantity;
        for (const l of e.lots ?? []) {
          // The last of the sale come back, in their order: lineUnits.ts.
          const t = take(
            [...(from ?? [])].reverse(),
            l.quantity,
            (p) => p.source === l.source
          );
          back.push(...t.out.reverse());
          short = near(short - l.quantity + t.short);
        }
        if (average && short > 0) {
          const t = take(from ?? [], short, () => true);
          back.push(...t.out);
          short = t.short;
        }
        // Issue 424: whose part comes back isn't followed by place.
        if (average)
          for (const p of back)
            if (byPlace(p.receipt, goods)) cantGoods(goods, 'places');
        // Of a sale from before lots were recorded.
        if (short > 0)
          here.push({
            receipt: '',
            line: 0,
            source,
            units: short,
            price: value / e.quantity,
          });
        // Which of the credited units these are isn't followed.
        cant(
          back.filter(
            (p) => receipts.get(p.receipt)?.goods.get(goods)?.noted.gone
          ),
          'returned'
        );
        const sale = sales.get(
          `${against.get(e.referenceName) ?? ''}\u0000${place}`
        );
        const mixed =
          !average && sale && (isMixed(sale) || isUneven(back, e))
            ? atAverage(sale, back, e, await isAllBilled(sale))
            : back;
        if (average && short > 0) cantGoods(goods, 'noLots');
        if (mixed !== back) {
          const its = [...sale!.pieces, ...back];
          const names = its.map(ownerOf).filter((n) => receipts.has(n));
          out.joint.push(names);
          const linesOf = (p: Piece) =>
            receipts.get(p.receipt)?.goods.get(goods)?.lines.length ?? 1;
          if (its.some((p) => p.isBack || linesOf(p) > 1))
            for (const n of names) receipts.get(n)!.isUnsure = true;
        }
        for (const p of mixed) here.push({ ...p, isBack: true });
        await went(e, mixed, value, -1, cost);
        continue;
      }
      const account = movement?.accounts.get(e.name);
      const pair = pairOf(e, account);
      if (movement?.type === MovementTypeEnum.MaterialReceipt) {
        const t = take(kept.get(pair) ?? [], e.quantity, () => true);
        const units = near(e.quantity - t.short);
        const part = units / e.quantity;
        if (units) {
          for (const p of t.out) here.push({ ...p, source });
          const its = { ...e, quantity: units };
          await went(its, t.out, value * part, -1, account ?? cost, pair);
        }
        if (t.short > 0) {
          const price = value / e.quantity;
          here.push({ receipt: '', line: 0, source, units: t.short, price });
          comesIn({ ...e, quantity: t.short }, value * (1 - part));
        }
        continue;
      }
      const queue = carried.get(`${e.referenceName}\u0000${goods}`) ?? [];
      const t = take(queue, e.quantity, () => true);
      for (const p of t.out) here.push({ ...p, source });
      const from = moving.get(`${e.referenceName}\u0000${goods}`);
      if (from?.units) addPool(poolAt(place), from, e.quantity / from.units);
      else comesIn(e, value);
      if (t.short > 0)
        here.push({
          receipt: '',
          line: 0,
          source,
          units: t.short,
          price: value / e.quantity,
        });
      continue;
    }

    const wants = -e.quantity;
    if (e.lot) {
      const lot = sourceOf(ModelNameEnum.PurchaseReceipt, e.lot);
      const t = take(here, wants, (p) => p.source === lot);
      const g = receipts.get(e.lot)?.goods.get(goods);
      if (g) {
        g.sent = near(g.sent + wants);
        // Those a note left here go first, at what it credited 3389 with.
        const noted = Math.min(g.noted.here, wants);
        g.noted.here = near(g.noted.here - noted);
        g.noted.back = near(g.noted.back + noted);
        // They go at the bill's cost; a mixture stays with the others.
        if (t.out.some((p) => p.up !== undefined)) cant(t.out, 'returned');
      }
      // Average cost takes others' units when its own are used up.
      if (t.short > 0 && average) {
        take(here, t.short, () => true);
        if (g?.notes.length) cantGoods(goods, 'returned');
      } else if (t.short > 0) cant([{ receipt: e.lot } as Piece], 'unclear');
      await went(e, t.out, value, 1, null);
      continue;
    }
    if (!e.lots?.length) {
      cant(here, 'noLots');
      if (average) cantGoods(goods, 'noLots');
      take(here, wants, () => true);
      continue;
    }
    const pieces: Piece[] = [];
    let missing = 0;
    for (const l of e.lots) {
      const t = take(here, l.quantity, (p) => p.source === l.source);
      pieces.push(...t.out);
      // At average cost two may have recorded the same goods, when one was
      // entered late: the rest is of the first goods there, as in Valuer.
      if (t.short > 0 && average) missing = near(missing + t.short);
      else if (t.short > 0) cant([...here, ...t.out], 'unclear');
    }
    if (missing) pieces.push(...take(here, missing, () => true).out);
    if (movement?.type === MovementTypeEnum.MaterialTransfer) {
      const k = `${e.referenceName}\u0000${goods}`;
      carried.set(k, [...(carried.get(k) ?? []), ...pieces]);
      // Its value goes with the units, the bills' part too.
      await went(e, pieces, value, 1, 'moved');
      continue;
    }
    if (movement && movement.type !== MovementTypeEnum.MaterialIssue) {
      cant(pieces, 'made');
      if (average) cantGoods(goods, 'made');
      continue;
    }
    if (e.referenceType === ModelNameEnum.Shipment) {
      const k = `${e.referenceName}\u0000${place}`;
      sold.set(k, [...(sold.get(k) ?? []), ...pieces.map((p) => ({ ...p }))]);
      const sale: Sale = sales.get(k) ?? {
        entry: e,
        pieces: [],
        took: emptyPool(),
        since: new Map(),
        put: { right: 0, whole: new Map() },
        back: 0,
      };
      sale.pieces.push(...pieces.map((p) => ({ ...p })));
      sales.set(k, sale);
    }
    const account = movement ? movement.accounts.get(e.name) ?? cost : cost;
    const pair = pairOf(e, account);
    const again = movement ? Math.min(wants, back.get(pair) ?? 0) : 0;
    if (again > 0) {
      add(back, pair, -again);
      const stay = take(pieces, again, () => true).out;
      kept.set(pair, [...(kept.get(pair) ?? []), ...stay]);
      const its = { ...e, quantity: -again };
      await went(its, stay, (value * again) / wants, 1, account, pair);
    }
    const rest = near(wants - again);
    if (rest > 0) {
      const gone = pieces.filter((p) => p.units > 0);
      const its = { ...e, quantity: -rest };
      await went(its, gone, (value * rest) / wants, 1, account);
    }
  }
  await endRests();
  for (const x of papers) await turn(x);
  for (const [place, pieces] of at)
    for (const piece of pieces)
      if (piece.units > 0) out.left.push({ place, piece });
  if (average) {
    for (const [place, p] of pools) {
      const [item, , batch] = place.split('\u0000');
      const r = leadOf(goodsKey(item, batch));
      if (!r) continue;
      const { units, base } = p;
      r.right.stock.set(place, { units, base, amount: p.up });
      const amount = [...p.whole.values()].reduce((a, n) => a + n, 0);
      r.whole.stock.set(place, { units, base, amount });
    }
    // An average is of all receipts of the goods.
    const of = new Map<string, string[]>();
    for (const r of receipts.values())
      for (const k of r.goods.keys()) of.set(k, [...(of.get(k) ?? []), r.name]);
    out.joint.push(...of.values());
  }
  return out;

  /** The receipt that the average's amounts are counted for. */
  function leadOf(goods: string): Receipt | undefined {
    return [...receipts.values()].find((r) => r.goods.has(goods));
  }

  function cantGoods(goods: string, why: CantTell) {
    const r = leadOf(goods);
    if (r) r.cant ??= why;
  }

  function comesIn(e: ValuedEntry, base: number, line?: Line) {
    const latest = Date.parse(e.created);
    const goods = goodsKey(e.item, e.batch);
    const isReceipt = e.referenceType === ModelNameEnum.PurchaseReceipt;
    const g = isReceipt
      ? receipts.get(e.referenceName)?.goods.get(goods)
      : undefined;
    const own = g && line ? shared(g)[g.lines.indexOf(line)] : undefined;
    const isOwn =
      own && !isSpread(g!) && shared(g!).every((l) => l.billed === l.units);
    const whole = isOwn
      ? new Map([[own.year, (own.up * e.quantity) / own.units]])
      : g
      ? partOf(wholeOf(g), e.quantity / unitsOf(g))
      : new Map();
    const units = e.quantity;
    addPool(poolAt(placeOf(e)), { units, base, up: 0, whole, latest });
  }

  /** The bills' part of a receipt's goods, by the bills' years. */
  function wholeOf(g: Goods): Map<string, number> {
    const out = new Map<string, number>();
    for (const l of g.lines) if (l.up) add(out, l.year, l.up);
    return out;
  }

  /** Right on the cost, at average cost; what it is for is kept by goods. */
  function addCost(
    kind: 'right' | 'whole',
    goods: string,
    account: string,
    year: string,
    amount: number
  ) {
    add(leadOf(goods)![kind].cost, `${account}\u0000${year}`, amount);
    add(costs[kind], JSON.stringify([goods, account]), amount);
    out.costs.push({ kind, goods, account, year, amount });
  }

  /** Units of a receipt still here, by place. */
  function there(r: Receipt, goods: string): [string, number][] {
    const [item, batch] = goods.split('\u0000');
    const found: [string, number][] = [];
    for (const [place, pieces] of at) {
      const [i, , b] = place.split('\u0000');
      if (i !== item || b !== batch) continue;
      const n = pieces.reduce(
        (a, p) => (p.receipt === r.name ? a + p.units : a),
        0
      );
      if (n > 0) found.push([place, near(n)]);
    }
    return found;
  }

  /** Units of it issued to each account. */
  function issuedOf(r: Receipt, goods: string): Map<string, number> {
    const issued = new Map<string, number>();
    for (const x of out.gone)
      if (x.receipt === r.name && x.goods === goods && x.units > 0)
        if (x.account && x.account !== cost && !x.credit)
          add(issued, x.account, x.units);
    return issued;
  }

  /**
   * Issue 424: a unit's part of the bills, by the place it came in at, when
   * goods of one receipt came in at several places and it isn't the same.
   */
  function byPlace(
    receipt: string,
    goods: string
  ): ((line: number) => number) | null {
    const g = receipts.get(receipt)?.goods.get(goods);
    if (!g || isSpread(g)) return null;
    const all = new Map<string, { units: number; up: number }>();
    const placeAt = (i: number) => cameTo.get(lineKey(receipt, goods, i)) ?? '';
    for (const [i, l] of shared(g).entries()) {
      const x = all.get(placeAt(i)) ?? { units: 0, up: 0 };
      all.set(placeAt(i), { units: x.units + l.units, up: x.up + l.up });
    }
    const each = [...all.values()].map((x) => x.up / x.units);
    const least = 10 ** -decimalsOf(fyo);
    const isEven = each.every(
      (n) => Math.abs(n - each[0]) * unitsOf(g) <= least * (g.lines.length + 1)
    );
    if (isEven) return null;
    return (line) => {
      const { units, up } = all.get(placeAt(line))!;
      return up / units;
    };
  }

  /** Then the one bill for all units goes on them, wherever they are now. */
  async function putByPlace(x: Paper & Put, each: (line: number) => number) {
    const { r, g, goods } = x;
    if (
      g.sent ||
      g.notes.length ||
      g.again.length ||
      shared(g).some((l) => l.billed !== l.units)
    )
      cantGoods(goods, 'places');
    const year = await later(x.date, x.date);
    for (const [place, pieces] of at) {
      const [item, , batch] = place.split('\u0000');
      if (goodsKey(item, batch) !== goods) continue;
      for (const p of pieces)
        if (p.receipt === r.name) poolAt(place).up += each(p.line) * p.units;
    }
    for (const y of [...out.gone]) {
      if (y.receipt !== r.name || y.goods !== goods || !y.account) continue;
      const n = each(y.line) * y.units;
      addCost('right', goods, y.account, year, n);
    }
  }

  /** Average cost: a bill's part goes on what is here, the rest on the cost. */
  async function put(x: Paper & Put) {
    const { r, g, goods } = x;
    const uneven = byPlace(r.name, goods);
    if (uneven) return putByPlace(x, uneven);
    const units = g.lines.reduce((a, l) => a + l.units, 0);
    const billed = g.lines.reduce((a, l) => a + l.billed, 0);
    const year = await later(x.date, x.date);
    // Issue 346: a further bill, by the rule for those.
    const puts = g.lines.flatMap((l) => l.puts);
    const upTo = puts.filter((p) => p.bill === x.bill || isEarlier(p, x));
    const further = upTo.some((p) => p.bill !== x.bill);
    if (further && !g.notes.length && isAlone(r.name, goods))
      return byRule({ r, g, goods, year }, x.up, upTo, upAt, 'right');
    let rest = x.units;
    const each = x.up / x.units;
    for (const [place, n] of there(r, goods)) {
      const k = Math.min(rest, n);
      poolAt(place).up += each * k;
      rest = near(rest - k);
    }
    rest = near(rest - Math.max(0, near(g.sent - (units - billed))));
    const onCost = (account: string, most: number) => {
      const k = Math.min(rest, most);
      if (!(k > 0)) return;
      rest = near(rest - k);
      addCost('right', goods, account, year, each * k);
      if (account === cost) onSales(r, goods, 'right', year, each * k, each);
    };
    for (const [account, most] of issuedOf(r, goods)) onCost(account, most);
    onCost(cost, rest);
  }

  /**
   * Issue 346: at average cost units that no bill was for have a part of one
   * on them. It stays when they go back to the supplier, for the units that
   * lack it. Whose it is can be told where the receipt's goods are alone.
   */
  function carriedBy(e: ValuedEntry, g: Goods, never: number): Carried | null {
    const pool = poolAt(placeOf(e));
    const goods = goodsKey(e.item, e.batch);
    const whole = [...pool.whole.values()].reduce((a, n) => a + n, 0);
    if (!pool.units || (near(pool.up) === 0 && near(whole) === 0)) return null;
    if (!isAlone(e.lot, goods)) {
      cantGoods(goods, 'partlyBilled');
      return null;
    }
    const part = never / pool.units;
    return { g, up: pool.up * part, whole: partOf(pool.whole, part) };
  }

  /** What they carried, to the places that have less than one bill's part. */
  async function spread(e: ValuedEntry, { g, up, whole }: Carried) {
    const goods = goodsKey(e.item, e.batch);
    const year = await later(e.date, e.date);
    const of = { r: receipts.get(e.lot)!, g, goods, year };
    const puts = g.lines.flatMap((l) => l.puts);
    const before = puts.filter((x) => isEarlier(x, e));
    byRule(of, up, before, upAt, 'right');
    const all = [...whole.values()].reduce((a, n) => a + n, 0);
    const wholeAt = (place: string) => {
      const p = poolAt(place).whole;
      return {
        has: [...p.values()].reduce((a, n) => a + n, 0),
        add: (n: number) => add(p, year, n),
      };
    };
    byRule(of, all, puts, wholeAt, 'whole');
  }

  /** Of the bills' part by day, what a place has. */
  function upAt(place: string) {
    const p = poolAt(place);
    return { has: p.up, add: (n: number) => (p.up += n) };
  }

  /**
   * Issue 346: `amount` brings each place to where one bill for all units of
   * `bills` would have it. A place with more keeps it, the others get less.
   */
  function byRule(
    {
      r,
      g,
      goods,
      year,
    }: { r: Receipt; g: Goods; goods: string; year: string },
    amount: number,
    bills: Put[],
    onStock: (place: string) => { has: number; add: (n: number) => void },
    kind: 'right' | 'whole'
  ) {
    const billed = near(bills.reduce((a, x) => a + x.units, 0));
    if (near(amount) === 0 || !billed) return;
    const each = bills.reduce((a, x) => a + x.up, 0) / billed;
    const unbilled = near(
      unitsOf(g) - g.lines.reduce((a, l) => a + l.billed, 0)
    );
    // `sent` has these already: of the units a bill is for, those kept.
    let rest = near(billed - Math.max(0, near(g.sent - unbilled)));
    const lacks: { n: number; add: (n: number) => void }[] = [];
    const at = (most: number, has: number, put: (n: number) => void) => {
      const n = Math.max(0, Math.min(rest, most));
      rest = near(rest - n);
      const lack = (n * each - has) * Math.sign(amount);
      if (lack > 0) lacks.push({ n: lack, add: put });
    };
    for (const [place, n] of there(r, goods)) {
      const s = onStock(place);
      at(n, s.has, s.add);
    }
    const onCost = (account: string, most: number) => {
      const has = costs[kind].get(JSON.stringify([goods, account])) ?? 0;
      at(most, has, (n) => {
        addCost(kind, goods, account, year, n);
        if (account === cost) onSales(r, goods, kind, year, n, each);
      });
    };
    for (const [account, n] of issuedOf(r, goods)) onCost(account, n);
    onCost(cost, rest);
    const all = lacks.reduce((a, x) => a + x.n, 0);
    for (const x of lacks) x.add((amount * x.n) / all);
  }

  /**
   * What is put on the cost of goods sold is for the sales whose units have
   * less than `each`, the first ones first, as the posting has it
   * (BillParts.placeOnGone): a customer's return takes its units' part along.
   */
  function onSales(
    r: Receipt,
    goods: string,
    kind: 'right' | 'whole',
    year: string,
    amount: number,
    each: number
  ) {
    let rest = amount;
    for (const [k, sale] of sales) {
      if (goodsKey(sale.entry.item, sale.entry.batch) !== goods) continue;
      const mine = (all: Piece[]) =>
        all.reduce((a, p) => (p.receipt === r.name ? a + p.units : a), 0);
      const [units, still] = [mine(sale.pieces), mine(sold.get(k) ?? [])];
      if (!(still > 0)) continue;
      const since: Since = sale.since.get(r.name) ?? {
        right: 0,
        whole: new Map(),
      };
      sale.since.set(r.name, since);
      const of = (right: number, whole: Map<string, number>) =>
        kind === 'right'
          ? right
          : [...whole.values()].reduce((x, n) => x + n, 0);
      // Of a sale of other goods too, the average isn't this receipt's.
      const { took } = sale;
      const own = near(units - took.units) === 0;
      const has =
        (of(since.right, since.whole) + (own ? of(took.up, took.whole) : 0)) /
        units;
      const lack = Math.max(0, (each - has) * Math.sign(rest)) * still;
      const n = Math.min(Math.abs(rest), lack) * Math.sign(rest);
      if (near(n) === 0) continue;
      rest -= n;
      // Per unit sold, as those that came back before don't have it.
      const all = (n * units) / still;
      if (kind === 'right') since.right += all;
      else add(since.whole, year, all);
      if (kind === 'right') sale.put.right += n;
      else add(sale.put.whole, year, n);
    }
  }

  /** Of what was put on a sale since, the part of the units that come back. */
  async function sinceOf(
    sale: Sale,
    back: Piece[],
    e: ValuedEntry
  ): Promise<Since> {
    const left = near(sale.took.units - sale.back);
    const part = left > 0 ? Math.min(1, e.quantity / left) : 0;
    const { put } = sale;
    const out = (await isShared(sale, e))
      ? { right: put.right * part, whole: partOf(put.whole, part) }
      : ownSince(sale, back);
    put.right -= out.right;
    for (const [year, n] of out.whole) add(put.whole, year, -n);
    sale.back = near(sale.back + e.quantity);
    return out;
  }

  /**
   * Issue 344: goods of several receipts are mixed at average cost, so each
   * return has a share of all bills, once all of them are here.
   */
  async function isShared({ entry }: Sale, e: ValuedEntry): Promise<boolean> {
    const goods = goodsKey(entry.item, entry.batch);
    const pieces = [...sales.values()]
      .filter(
        (s) =>
          s.entry.referenceName === entry.referenceName &&
          goodsKey(s.entry.item, s.entry.batch) === goods
      )
      .flatMap((s) => s.pieces);
    const isMixedUp = new Set(pieces.map((p) => p.source)).size > 1;
    return isMixedUp && isAllBilled({ entry, pieces }, Date.parse(e.created));
  }

  function ownSince(sale: Sale, back: Piece[]): Since {
    const out: Since = { right: 0, whole: new Map() };
    for (const p of back) {
      const since = sale.since.get(p.receipt);
      if (!since) continue;
      const units = sale.pieces.reduce(
        (a, x) => (x.receipt === p.receipt ? a + x.units : a),
        0
      );
      out.right += (since.right * p.units) / units;
      for (const [year, n] of since.whole)
        add(out.whole, year, (n * p.units) / units);
    }
    return out;
  }

  /** Whether no other goods are in the average of the receipt's. */
  function isAlone(receipt: string, goods: string): boolean {
    return [...at].every(([place, pieces]) => {
      const [item, , batch] = place.split('\u0000');
      return (
        goodsKey(item, batch) !== goods ||
        pieces.every((p) => !(p.units > 0) || p.receipt === receipt)
      );
    });
  }

  /** `went` at average cost: the price and the bills' part of the pool. */
  async function wentAverage(
    e: ValuedEntry,
    pieces: Piece[],
    value: number,
    sign: 1 | -1,
    account: string | null,
    pair?: string
  ) {
    const goods = goodsKey(e.item, e.batch);
    const r = leadOf(goods);
    if (!r) return;
    const pool = poolAt(placeOf(e));
    const units = Math.abs(e.quantity);
    const latest = Date.parse(e.created);
    const sale = sales.get(
      `${
        sign === 1 ? e.referenceName : against.get(e.referenceName) ?? ''
      }\u0000${placeOf(e)}`
    );
    const took: Pool = { ...emptyPool(), units };
    const change = sign === 1 ? -1 : 1;
    let carries: Carried | null = null;
    if (sign === -1 && pair) {
      const was = moving.get(pair);
      if (!was?.units) return cantGoods(goods, 'unclear');
      took.base = (was.base * units) / was.units;
      took.up = (was.up * units) / was.units;
      took.whole = partOf(was.whole, units / was.units);
      took.latest = latest;
    } else if (sign === -1) {
      if (!sale?.took.units) return cantGoods(goods, 'noLots');
      took.base = (sale.took.base * units) / sale.took.units;
      took.whole = partOf(sale.took.whole, units / sale.took.units);
      const since = await sinceOf(sale, pieces, e);
      took.up = (sale.took.up * units) / sale.took.units + since.right;
      for (const [year, n] of since.whole) add(took.whole, year, n);
      took.latest = latest;
    } else if (account === null) {
      const g = receipts.get(e.lot)?.goods.get(goods);
      if (g && byPlace(e.lot, goods)) cantGoods(goods, 'places');
      // Of a receipt without a bill: as it was stored.
      took.base = g ? units * priceOf(g) : Math.abs(value);
      if (g) {
        const all = g.lines.reduce((a, l) => a + l.units, 0);
        const billed = g.lines.reduce((a, l) => a + l.billed, 0);
        const paid = (n: number) => Math.max(0, near(n - (all - billed)));
        const up = g.lines
          .flatMap((l) => l.puts)
          .filter((x) => isEarlier(x, e))
          .reduce((a, x) => a + x.up, 0);
        // `sent` has these already.
        const mine = paid(g.sent) - paid(near(g.sent - units));
        took.up = billed ? (up / billed) * mine : 0;
        if (billed) took.whole = partOf(wholeOf(g), mine / billed);
        const never = near(units - mine);
        if (never > 0 && !g.notes.length) carries = carriedBy(e, g, never);
        if (carries) {
          took.up += carries.up;
          for (const [y, n] of carries.whole) add(took.whole, y, n);
        }
      }
      took.latest = latest;
    } else {
      if (pool.latest > latest) cantGoods(goods, 'late');
      const part = pool.units ? units / pool.units : 0;
      took.base = pool.base * part;
      took.up = pool.up * part;
      took.whole = partOf(pool.whole, part);
    }
    addPool(pool, took, change);
    if (carries) await spread(e, carries);
    if (sale && sign === 1) addPool(sale.took, took);
    if (account === 'moved' || (pair && sign === 1)) {
      const k = pair ?? `${e.referenceName}\u0000${goods}`;
      const on = moving.get(k) ?? emptyPool();
      addPool(on, { ...took, latest });
      moving.set(k, on);
    }
    const extra = Math.abs(value) - took.base;
    r.rows++;
    add(r.booked, placeOf(e), -sign * extra);
    if (account === null) (receipts.get(e.lot) ?? r).open += sign * extra;
    else if (account === 'moved') moved(e, r, extra);
    else {
      const year = await later(e.date, e.date);
      add(r.cost, `${account}\u0000${year}`, sign * extra);
      if (pair) return;
      addCost('right', goods, account, year, sign * took.up);
      // In the later of the bill's year and the year they left.
      for (const [y, n] of took.whole)
        addCost('whole', goods, account, y > year ? y : year, sign * n);
    }
  }

  /**
   * Issue 404: the difference to the average cost, on the account it went to.
   * Of goods that are all gone it is what they left, the bills' part too; else
   * it is a price's, and the goods there keep the bills' part. Issue 377: it
   * brought them to what they can be worth at most, or at least (`worth`), so
   * what is right comes to that too, from its own amount. The rest of it is a
   * bill's part, which a debit note had taken off the cost.
   */
  async function restWent(e: ValuedEntry) {
    const goods = goodsKey(e.item, e.batch);
    const r = leadOf(goods);
    if (!r) return;
    const pool = poolAt(placeOf(e));
    const all = !(pool.units > SHORT);
    const out = -e.value.float;
    const { worth } = e.lots![0].average!;
    const over = pool.base + pool.up - fyo.pesa(worth).float;
    const base = all
      ? pool.base
      : out > 0
      ? Math.max(0, over)
      : Math.min(0, over);
    add(tookBeside, JSON.stringify([e.referenceName, goods]), out);
    const up = all ? pool.up : 0;
    const whole = all ? pool.whole : new Map<string, number>();
    pool.base -= base;
    pool.up -= up;
    if (all) pool.whole = new Map();
    const account = e.lots?.[0]?.average?.account ?? cost;
    const year = await later(e.date, e.date);
    r.rows++;
    add(r.booked, placeOf(e), base - out);
    add(r.cost, `${account}\u0000${year}`, out - base);
    addCost('right', goods, account, year, up);
    for (const [y, n] of whole)
      addCost('whole', goods, account, y > year ? y : year, n);
  }

  /**
   * A debit note's units: those sent back already, then those still here,
   * which keep their value until they go back. Only the rest lowers the cost,
   * of issued units first.
   */
  async function credit(n: Paper) {
    const { r, g, goods } = n;
    const units = g.lines.reduce((a, l) => a + l.units, 0);
    const billed = g.lines.reduce((a, l) => a + l.billed, 0);
    const back = Math.min(
      n.units,
      Math.max(0, near(g.sent - (units - billed) - g.noted.back))
    );
    const left = there(r, goods).reduce((a, [, k]) => a + k, 0);
    const here = Math.min(
      near(n.units - back),
      Math.max(0, near(left - g.noted.here))
    );
    let rest = near(n.units - back - here);
    g.noted.back = near(g.noted.back + back);
    g.noted.here = near(g.noted.here + here);
    g.noted.gone = near(g.noted.gone + rest);
    const year = await later(n.date, n.date);
    const lower = (account: string, most: number) => {
      const k = Math.min(rest, most);
      if (!(k > 0)) return;
      rest = near(rest - k);
      if (average) {
        const lead = leadOf(goods)!;
        for (const x of [lead.right, lead.whole])
          add(x.cost, `${account}\u0000${year}`, -eachOf(g) * k);
      }
      const of = { receipt: r.name, goods, line: 0, owned: false };
      out.gone.push({ ...of, units: -k, account, year, credit: true });
    };
    for (const [account, most] of issuedOf(r, goods)) lower(account, most);
    lower(cost, rest);
  }

  /**
   * Issue 343: a new bill for units of a debit note. Those that had left go
   * back on the accounts it lowered; those still here kept their value.
   */
  async function again(x: Paper) {
    const { r, g, goods } = x;
    let rest = Math.min(x.units, g.noted.gone);
    const here = near(x.units - rest);
    if (here > g.noted.here) r.cant ??= 'partlyBilled';
    g.noted.gone = near(g.noted.gone - rest);
    g.noted.here = Math.max(0, near(g.noted.here - here));
    const year = await later(x.date, x.date);
    const lowered = new Map<string, number>();
    for (const y of out.gone)
      if (y.credit && y.receipt === r.name && y.goods === goods && y.account)
        add(lowered, y.account, -y.units);
    for (const [account, most] of lowered) {
      const k = Math.min(rest, most);
      if (!(k > 0)) continue;
      rest = near(rest - k);
      if (average) {
        const lead = leadOf(goods)!;
        for (const to of [lead.right, lead.whole])
          add(to.cost, `${account}\u0000${year}`, eachOf(g) * k);
      }
      const of = { receipt: r.name, goods, line: 0, owned: false };
      out.gone.push({ ...of, units: k, account, year, credit: true });
    }
  }

  function lineOf(p: Piece, goods: string): Line | undefined {
    return receipts.get(p.receipt)?.goods.get(goods)?.lines[p.line];
  }

  /** A unit's part of the bills that come before `e`, or after it, by day. */
  function upBy(p: Piece, e: ValuedEntry, before: boolean): number {
    const goods = goodsKey(e.item, e.batch);
    const l = lineOf(p, goods);
    const of = (such: (x: Put) => boolean) =>
      l?.billed
        ? l.puts.filter(such).reduce((a, x) => a + x.up, 0) / l.billed
        : 0;
    const { up, since } = p;
    if (up === undefined) return of((x) => isEarlier(x, e) === before);
    const after = since
      ? of((x) => !isEarlier(x, since) && !isEarlier(x, e))
      : 0;
    return before ? up - after : after;
  }

  /** Whether the sale took units of different cost. */
  function isMixed({ entry, pieces }: Sale): boolean {
    const costs = pieces.map((p) => p.price + upBy(p, entry, true));
    return costs.some((c) => Math.abs(c - costs[0]) > 1e-6);
  }

  /** Whether bills since the sale put unlike parts on what comes back now. */
  function isUneven(back: Piece[], e: ValuedEntry): boolean {
    const parts = back.map((p) => upBy(p, e, true));
    return parts.some((n) => Math.abs(n - parts[0]) > 1e-6);
  }

  /** Whether all goods of the sale had their bills `when` (returnedShare.ts). */
  async function isAllBilled(
    { entry, pieces }: Pick<Sale, 'entry' | 'pieces'>,
    when = Date.parse(entry.created)
  ): Promise<boolean> {
    const names = [...new Set(pieces.map((p) => p.receipt).filter(Boolean))];
    const unread = names.filter((n) => !billed.has(n));
    for (const [n, x] of await billedFrom(fyo, unread)) billed.set(n, x);
    return allBilled(
      billed,
      pieces.map((p) => sourceOf(ModelNameEnum.PurchaseReceipt, p.receipt)),
      goodsKey(entry.item, entry.batch),
      when
    );
  }

  /**
   * Issues 312 and 344: goods come back at the sale's average price, with the
   * bills of their own receipt; with the average of those, too, when the sale
   * had them all (`all`). They come in at one value, `e`'s, so up to then each
   * has the same part. As right: at the sale's average with all bills, as the
   * issue told accountants (`whole`).
   */
  function atAverage(
    { entry, pieces }: Sale,
    back: Piece[],
    e: ValuedEntry,
    all: boolean
  ): Piece[] {
    const units = pieces.reduce((a, p) => a + p.units, 0);
    const price = pieces.reduce((a, p) => a + p.units * p.price, 0) / units;
    const up =
      pieces.reduce((a, p) => a + p.units * upBy(p, entry, true), 0) / units;
    const goods = goodsKey(entry.item, entry.batch);
    const allOf = (p: Piece) => {
      const l = lineOf(p, goods);
      return p.whole ?? p.up ?? (l?.billed ? l.up / l.billed : 0);
    };
    const whole = pieces.reduce((a, p) => a + p.units * allOf(p), 0) / units;
    const owner = pieces.find((p) => receipts.has(ownerOf(p)));
    // Its receipt's bills since the sale; of them, those after the return.
    const later = (p: Piece) => upBy(p, e, false);
    // A lot's units in the sale come back alike, also of two lines.
    const own = (back: Piece) => {
      const its = pieces.filter((p) => p.source === back.source);
      const n = its.reduce((a, p) => a + p.units, 0);
      return its.reduce((a, p) => a + p.units * upBy(p, entry, true), 0) / n;
    };
    const upTo =
      back.reduce(
        (a, p) =>
          a +
          p.units * ((all ? up : own(p)) + upBy(p, entry, false) - later(p)),
        0
      ) / back.reduce((a, p) => a + p.units, 0);
    return back.map((p) => ({
      ...p,
      price,
      up: upTo + later(p),
      since: { date: e.date, created: e.created },
      whole,
      owner: receipts.has(p.receipt) ? undefined : owner && ownerOf(owner),
    }));
  }

  /**
   * An outflow (`sign` 1) or a customer's return (-1) of `pieces`: what its
   * value has besides their price is of the bills. `account`: null when they
   * go back to the supplier, 'moved' when they stay in stock. `pair`: they are
   * taken out and brought back, so none are gone.
   */
  async function went(
    e: ValuedEntry,
    pieces: Piece[],
    value: number,
    sign: 1 | -1,
    account: string | null,
    pair?: string
  ) {
    const place = placeOf(e);
    const goods = goodsKey(e.item, e.batch);
    const base = pieces.reduce((a, p) => a + p.units * p.price, 0);
    const extra = Math.abs(value) - base;
    const of = new Map<string, number>();
    for (const p of pieces) {
      const owner = ownerOf(p);
      const r = receipts.get(owner);
      if (!r) continue;
      const l = lineOf(p, goods);
      const each = p.up ?? (l?.billed ? l.up / l.billed : 0);
      add(of, owner, p.units * each);
      if (account !== 'moved' && !pair)
        out.gone.push({
          receipt: owner,
          goods,
          line: p.owner ? 0 : p.line,
          units: sign * p.units,
          up: p.up,
          whole: p.whole,
          owned: Boolean(p.owner),
          account,
          year: await later(e.date, e.date),
        });
    }
    if (average) return wentAverage(e, pieces, value, sign, account, pair);
    const least = 10 ** -decimalsOf(fyo) * (pieces.length + 1);
    if (!of.size && Math.abs(extra) <= least) return;
    // Issue 368: it is on 3389 for that receipt, not for others of the goods.
    if (!of.size && account === null && e.lot && told.has(e.lot)) return;
    const shares = of.size ? split(of, extra) : behind(place, goods, extra);
    if (!of.size && !shares) {
      // Before v0.4.48 a debit note for goods that had left could take its
      // amount off another receipt's: these left at another price than theirs.
      for (const r of receipts.values())
        if (r.goods.has(goods)) r.cant ??= 'unclear';
      return;
    }
    if (!shares) out.joint.push([...of.keys()]);
    let first = true;
    for (const name of (shares ?? of).keys()) {
      const r = receipts.get(name)!;
      r.rows++;
      const x = shares ? shares.get(name)! : first ? extra : 0;
      first = false;
      add(r.booked, place, -sign * x);
      if (account === null) r.open += sign * x;
      else if (account === 'moved') moved(e, r, x);
      else
        add(r.cost, `${account}\u0000${await later(e.date, e.date)}`, sign * x);
    }

    /**
     * Units of receipts that aren't read take out what the others left behind
     * in the place, or a part of it: by receipt, when `extra` isn't more.
     */
    function behind(
      place: string,
      goods: string,
      extra: number
    ): Map<string, number> | null {
      if (sign === -1) return null;
      const left = new Map<string, number>();
      let sum = 0;
      for (const r of receipts.values()) {
        if (!r.goods.has(goods)) continue;
        const its = (at.get(place) ?? []).filter((p) => ownerOf(p) === r.name);
        const right = its.reduce((n, p) => {
          const l = lineOf(p, goods);
          return n + p.units * (p.up ?? (l?.billed ? l.up / l.billed : 0));
        }, 0);
        const rest = (r.booked.get(place) ?? 0) - right;
        if (Math.abs(rest) <= least) continue;
        left.set(r.name, rest);
        sum += rest;
      }
      if (!left.size || sum * extra <= 0) return null;
      if (Math.abs(sum - extra) <= least + left.size) return left;
      if (Math.abs(extra) > Math.abs(sum)) return null;
      // Whose part it is can't be told: they are one line from here on.
      if (left.size > 1) out.joint.push([...left.keys()]);
      return new Map([...left].map(([name, n]) => [name, (n * extra) / sum]));
    }
  }

  /** The part moved with the units is on the stock where they came in. */
  function moved(e: ValuedEntry, r: Receipt, x: number) {
    const to = entries.find(
      (y) =>
        y.quantity > 0 &&
        y.referenceType === e.referenceType &&
        y.referenceName === e.referenceName &&
        y.item === e.item &&
        y.batch === e.batch
    );
    if (to) add(r.booked, placeOf(to), x);
    else r.cant ??= 'unclear';
  }
}

/**
 * Goods with serial numbers have a row for each unit, all at the average of
 * their document's line: one row here, so that its value is of its units.
 */
function asOneRow(
  entries: ValuedEntry[],
  movements: Awaited<ReturnType<typeof movementsOf>>
): ValuedEntry[] {
  const out: ValuedEntry[] = [];
  const at = new Map<string, number>();
  for (const e of entries) {
    const isReceipt = e.referenceType === ModelNameEnum.PurchaseReceipt;
    if (!e.serialNumber || !e.quantity || isReceipt) {
      out.push(e);
      continue;
    }
    const key = JSON.stringify([
      e.referenceType,
      e.referenceName,
      placeOf(e),
      e.quantity > 0,
      movements.get(e.referenceName)?.accounts.get(e.name),
    ]);
    const i = at.get(key);
    if (i === undefined) {
      at.set(key, out.push(e) - 1);
      continue;
    }
    const was = out[i];
    out[i] = {
      ...was,
      quantity: near(was.quantity + e.quantity),
      value: was.value.add(e.value),
      lots: was.lots && e.lots && [...was.lots, ...e.lots],
    };
  }
  return out;
}

/**
 * What of `extra` is each receipt's: with one, all; with more, those that
 * have their whole part in it, if just one choice of them gives `extra`.
 */
export function split(
  of: Map<string, number>,
  extra: number
): Map<string, number> | null {
  const all = [...of];
  if (all.length === 1) return new Map([[all[0][0], extra]]);
  const with_ = all.filter(([, x]) => Math.abs(x) > 0.5);
  if (with_.length > 10) return null;
  const fits: Map<string, number>[] = [];
  for (let bits = 0; bits < 1 << with_.length; bits++) {
    const chosen = with_.filter((_, i) => bits & (1 << i));
    const sum = chosen.reduce((a, [, x]) => a + x, 0);
    if (Math.abs(sum - extra) > 1 + chosen.length * 0.5) continue;
    const m = new Map(all.map(([name]) => [name, 0]));
    for (const [name, x] of chosen) m.set(name, x);
    const [first] = chosen[0] ?? all[0];
    m.set(first, m.get(first)! + extra - sum);
    fits.push(m);
  }
  return fits.length === 1 ? fits[0] : null;
}
