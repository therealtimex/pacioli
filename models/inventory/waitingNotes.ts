/**
 * Issue 379: posted debit notes whose goods haven't gone back to the supplier
 * in the books, and goods that went back without a debit note. Each leaves an
 * amount on goods received, not yet invoiced, that only the other one clears.
 * In every country. Read-only, for Month end.
 *
 * Told by document, not by the account's balance: two that wait can add up to
 * nothing. The amounts are what the documents posted there, so a note that an
 * earlier version matched with other goods, and left nothing, isn't listed.
 */
import type { Fyo } from 'fyo';
import type { Invoice, TaxDetail } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { storedCalendarDate } from 'utils/dates';
import { linesOf as notedLines, movedBy } from './noteSwaps';
import { vatGoesToCost } from '../baseModels/Invoice/vatInCost';
import { postedAt } from './receiptBilling';
import {
  receiptLineAmounts,
  receivedNotBilledAccount,
  wentBackBefore,
} from './receiptDiscount';
import { billedCost, tookSince } from './tookSince';
import { papersByOrder } from './billedByOrder';
import type { OrderPapers } from './billedByOrder';
import { stillMissing } from './replacedByOrder';
import {
  billsOf,
  delivered,
  isLinked,
  rowsBy,
  withDeliveries,
} from './deliveries';
import type { Took } from './tookSince';
import { decimalsOf } from './valuation';

export interface WaitingGoods {
  item: string;
  units: number;
  /** In stock on the last day, when that is less than `units`. */
  left?: number;
  /**
   * As many of `units` were billed and haven't come. The note can be for those:
   * then nothing goes back. Nobody can tell from the documents.
   */
  never?: number;
}

export interface WaitingNote {
  name: string;
  date: string;
  party: string;
  receipt: string;
  goods: WaitingGoods[];
  /** What it left on the account that is still open; none for `never`. */
  amount: Money;
  /** Goods returns after the period that take some or all of it. */
  later: { name: string; date: string }[];
  /** Went back with no bill for them: are they the note's goods? */
  others: Back[];
}

export interface Back {
  name: string;
  item: string;
  units: number;
  rate: number;
  /** At the note's price: if they are, nothing is missing. */
  isSame?: true;
  /**
   * At another price: what took the item's goods after it, if anything did.
   * `most`: what its cancel and new entry can put in the wrong place then; not
   * there if that can't be worked out.
   */
  since?: Took & { most?: Money };
}

export interface BackWithoutNote {
  name: string;
  date: string;
  party: string;
  receipt: string;
  goods: WaitingGoods[];
  /** What the bills have for these goods, without the VAT that is deducted. */
  amount: Money;
  /** What the bills have for these goods, with their VAT. */
  owed: Money;
  /** The bill's lines for them have several prices: both are an average. */
  isAverage?: true;
  /** Nothing of those bills is unpaid today, so the supplier owes it. */
  isPaid: boolean;
  /** What is unpaid of them today, when that is less than `owed`. */
  open?: Money;
  /** Debit notes after the period that take some or all of it. */
  later: { name: string; date: string }[];
  /**
   * Issue 425: goods that had gone back before `bill`, and it can't be told
   * whether they are on it. The amounts hold if they are.
   */
  ifOn?: { item: string; bill: string }[];
}

/**
 * Issue 452: goods that went back at one price, and a debit note at another
 * that counts as theirs: right if they are the same goods. Read by what the
 * documents moved, so one that moved nothing isn't here.
 */
export interface MatchedPair {
  note: string;
  back: string;
  receipt: string;
  party: string;
  /** The later day of the two: when it came about. */
  date: string;
  backDate: string;
  item: string;
  units: number;
  /** What the goods went back at, and what the note is for. */
  rate: number;
  price: number;
  /**
   * On the goods, in stock or gone since; below nothing: taken off them. Not
   * where goods at several other prices had gone back: it can't be told.
   */
  amount?: Money;
  /**
   * A debit note for goods at `rate` that came after it and waits: one goods
   * return is left then. The stock is right after it, whichever went first.
   */
  other?: string;
}

export interface Waiting {
  notes: WaitingNote[];
  /**
   * Issue 472: with goods that came in from the order, Month end doesn't name
   * one that is for more than is here: those may never have come.
   */
  hidden?: WaitingNote[];
  backs: BackWithoutNote[];
  /**
   * Issue 425: `bill\u0000item` of goods that had gone back before the bill,
   * and it can't be told whether they are on it; what they left on the account.
   * A bill for as many as came has them. Those that aren't on it are nowhere.
   */
  before: Map<string, number>;
  pairs?: MatchedPair[];
}

type Row = Record<string, string | number | null>;
type Kind = 'bill' | 'note' | 'back';
interface Paper extends Row {
  name: string;
}
/** What one document has open for goods at one price. */
interface Open {
  paper: Paper;
  key: string;
  units: number;
  value: number;
  with: Paper[];
  /**
   * As many went back at its price with no bill for them. The postings match
   * those with the note, so it isn't open for goods at another price.
   */
  maybe?: { of: Free; units: number }[];
  /** Goods that had gone back before their bill. */
  isLater?: true;
  /** That bill. */
  bill?: string;
  /** It can't be told whether that bill has them. */
  isAsked?: true;
  /** Of a note's units: as many can be for goods that never came. */
  never?: number;
}
type Free = Back & { key: string };
/** Units of a goods return that a debit note at another price settled. */
interface Pair {
  note: Paper;
  back: Paper;
  noteKey: string;
  backKey: string;
  units: number;
  /** What it put on other goods, or took off them, in all. */
  value: number;
  /** What came last of them, so when it came about. */
  by: Paper;
}
interface State {
  /** Came in, with no bill for them. */
  open: Map<string, number>;
  /** Billed, and they haven't come. */
  short: Map<string, number>;
  notes: Open[];
  backs: Open[];
  done: Open[];
  /** Went back with no bill for them, and no note is for them. */
  free: Free[];
  pairs: Pair[];
  /**
   * Goods of which some had gone back at several other prices when a note came,
   * or the other way round: what each pair put on them can't be told then, nor
   * for as long as the receipt is read: no later document says it afterwards.
   */
  mixed: Set<string>;
}

const { PurchaseInvoice, PurchaseReceipt } = ModelNameEnum;
const near = (n: number) => Math.round(n * 1e6) / 1e6;
const total = (list: { units: number }[]) =>
  near(list.reduce((a, x) => a + x.units, 0));
const goodsOf = (r: Row) => `${String(r.item)}\u0000${String(r.batch ?? '')}`;
const isOf = (goods: string, key: string) => key.startsWith(`${goods}\u0000`);
/** The price that ends the key of goods told apart by it. */
const priceOf = (key: string) =>
  Number(key.slice(key.lastIndexOf('\u0000') + 1));
const dayOf = (r: Row) => storedCalendarDate(r.date as string) ?? '';
const unitsOf = (r: Row) => Math.abs(Number(r.quantity ?? 0));

const liveIn =
  (fyo: Fyo) => async (schemaName: string, filters: Record<string, unknown>) =>
    (await fyo.db.getAllRaw(schemaName, {
      fields: [
        'name',
        'date',
        'party',
        'returnAgainst',
        'backReference',
        ...(schemaName === PurchaseInvoice ? ['exchangeRate'] : []),
      ],
      filters: { submitted: true, cancelled: false, ...filters } as Record<
        string,
        boolean
      >,
    })) as Paper[];

interface Papers {
  receipts: Paper[];
  bills: Paper[];
  notes: Paper[];
  backs: Paper[];
}
const named = (rows: Row[], field: string) => [
  ...new Set(rows.flatMap((r) => (r[field] ? [String(r[field])] : []))),
];

/** Of every receipt that some went back of, or a debit note is for. */
async function allPapers(fyo: Fyo, toDate: string): Promise<Papers | null> {
  const live = liveIn(fyo);
  const isReturn = { returnAgainst: ['!=', ''] };
  const real = (r: Row) => Boolean(r.returnAgainst);
  const [notes, backs] = [
    (await live(PurchaseInvoice, isReturn)).filter(real),
    (await live(PurchaseReceipt, isReturn)).filter(real),
  ];
  if (![...notes, ...backs].some((r) => dayOf(r) <= toDate)) return null;

  const credited = await live(PurchaseInvoice, {
    name: ['in', named(notes, 'returnAgainst')],
  });
  const receipts = new Map<string, Paper>();
  const add = (rows: Paper[]) =>
    rows.forEach((r) => !r.returnAgainst && receipts.set(r.name, r));
  add(
    await live(PurchaseReceipt, {
      name: [
        'in',
        [...named(backs, 'returnAgainst'), ...named(credited, 'backReference')],
      ],
    })
  );
  // Or the receipt was made from its bill.
  add(
    await live(PurchaseReceipt, {
      backReference: ['in', named(credited, 'name')],
    })
  );
  if (!receipts.size) return null;
  const near = await withDeliveries(live, [...receipts.values()]);
  const bills = new Map([...credited, ...near.bills].map((b) => [b.name, b]));
  return {
    receipts: near.receipts,
    bills: [...bills.values()],
    ...{ notes, backs },
  };
}

/** What waits on each receipt, up to a day. */
async function reader(fyo: Fyo, account: string, its: Papers) {
  const { receipts: all, bills, notes, backs } = its;
  const linesOf = async (
    schemaName: string,
    parents: Row[],
    more: string[] = []
  ) => {
    const by = new Map<string, Row[]>();
    if (!parents.length) return by;
    for (const l of (await fyo.db.getAllRaw(schemaName, {
      fields: [
        'name',
        'parent',
        'idx',
        'item',
        'batch',
        'quantity',
        'rate',
        ...more,
      ],
      filters: { parent: ['in', named(parents, 'name')] },
      orderBy: 'idx',
      order: 'asc',
    })) as Row[]) {
      const its = by.get(String(l.parent)) ?? [];
      by.set(String(l.parent), [...its, l]);
    }
    return by;
  };
  const came = await linesOf(ModelNameEnum.PurchaseReceiptItem, all);
  const sent = await linesOf(ModelNameEnum.PurchaseReceiptItem, backs);
  const papers = [...bills, ...notes];
  const invoiced = await linesOf(ModelNameEnum.PurchaseInvoiceItem, papers, [
    'account',
  ]);
  for (const [name, lines] of invoiced)
    invoiced.set(
      name,
      lines.filter((l) => l.account === account)
    );
  const posted = await postedAt(fyo, named([...papers, ...backs], 'name'));
  // Goods that cost nothing have no row but in the stock ledger.
  const silent = named(backs, 'name').filter((name) => !posted.has(name));
  for (const x of silent.length ? await stockRowsOf(silent) : []) {
    const [name, time] = [String(x.referenceName), String(x.created ?? '')];
    if (time < (posted.get(name) ?? '~')) posted.set(name, time);
  }
  const values = await valuesOn(fyo, account, [...papers, ...backs]);
  const least = 10 ** -decimalsOf(fyo);
  const atBill = await billPrices(fyo, all, bills, came, least);
  for (const r of all) atBill(r.name, came.get(r.name) ?? []);
  for (const b of backs)
    atBill(String(b.returnAgainst), sent.get(b.name) ?? []);
  const moved = await movedBy(fyo, PurchaseInvoice, named(papers, 'name'));
  const movedBack = await movedBy(fyo, PurchaseReceipt, named(backs, 'name'));
  const billsOn = billsOf(bills);
  const notesOn = rowsBy(notes, 'returnAgainst');
  const backsOn = rowsBy(backs, 'returnAgainst');
  const partOf = await partsOf();
  const apartOf = await postedApart();

  const at = (p: Paper) => `${posted.get(p.name) ?? dayOf(p)} ${p.name}`;
  const of = (group: Paper[]) => {
    const own = billsOn(group);
    const events = [
      ...own.map((paper) => ({ kind: 'bill' as Kind, paper })),
      ...notesOn(named(own, 'name')).map((paper) => ({
        kind: 'note' as Kind,
        paper,
      })),
      ...backsOn(named(group, 'name')).map((paper) => ({
        kind: 'back' as Kind,
        paper,
      })),
    ].sort((a, b) => (at(a.paper) < at(b.paper) ? -1 : 1));
    const read = (last: string) =>
      walk(
        group.flatMap((r) => came.get(r.name) ?? []),
        events.filter((e) => dayOf(e.paper) <= last),
        (e) => (e.kind === 'back' ? sent : invoiced).get(e.paper.name) ?? [],
        values,
        moved,
        movedBack,
        partOf,
        apartOf,
        least,
        new Set(group.flatMap((r) => (dayOf(r) > last ? [r.name] : [])))
      );
    return { its: own, events, read };
  };
  /**
   * Of the group's receipts, the one that a debit note's goods came on: at
   * their price, and with the most of them that haven't gone back.
   */
  const receiptOf = (group: Paper[], { key }: Open) => {
    const here = (r: Paper) => {
      const isIts = (l: Row) =>
        key === goodsOf(l) || key === `${goodsOf(l)}\u0000${Number(l.rate)}`;
      const back = backsOn([r.name]);
      const units = (papers: Paper[], by: Map<string, Row[]>) =>
        papers
          .flatMap((p) => by.get(p.name) ?? [])
          .filter(isIts)
          .reduce((a, l) => a + unitsOf(l), 0);
      return units([r], came) - units(back, sent);
    };
    return group.reduce((a, r) => (here(r) > here(a) ? r : a));
  };
  return { of, least, receiptOf, atBill };

  /**
   * By line of a debit note: the VAT in its goods' cost less their discount,
   * for each unit. Only where a receipt has goods at several prices.
   */
  async function partsOf(): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    const isSeveral = (r: Row) => {
      const at = new Map<string, number>();
      return (came.get(String(r.name)) ?? []).some((l) => {
        const [goods, price] = [goodsOf(l), Number(l.rate ?? 0)];
        const had = at.get(goods) ?? price;
        at.set(goods, had);
        return had !== price;
      });
    };
    const those = all.filter(isSeveral);
    const from = new Set(billsOn(those).map((b) => b.name));
    for (const { name, returnAgainst } of notes) {
      if (!from.has(String(returnAgainst))) continue;
      const note = (await fyo.doc.getDoc(PurchaseInvoice, name)) as Invoice;
      for (const { row, part } of await notedLines(note, account))
        if (part) out.set(row, part);
    }
    return out;
  }

  /**
   * Issue 473: of a debit note with goods that no receipt of its bill has,
   * what each line posted.
   */
  async function postedApart(): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    for (const group of delivered(all, bills)) {
      const goods = new Set(
        group.flatMap((r) => (came.get(r.name) ?? []).map(goodsOf))
      );
      for (const { name } of notesOn(named(billsOn(group), 'name'))) {
        const lines = invoiced.get(name) ?? [];
        if (lines.every((l) => goods.has(goodsOf(l)))) continue;
        const note = (await fyo.doc.getDoc(PurchaseInvoice, name)) as Invoice;
        for (const { row, posted } of await receiptLineAmounts(note))
          out.set(row, Math.abs(posted.float));
      }
    }
    return out;
  }

  async function stockRowsOf(names: string[]) {
    return (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
      fields: ['referenceName', 'created'],
      filters: {
        referenceType: PurchaseReceipt,
        referenceName: ['in', names],
      },
    })) as Row[];
  }
}

type Then = Pick<State, 'notes' | 'pairs' | 'mixed'>;
/** What stands, apart for those whose own debit note has come since. */
function pairsIn(fyo: Fyo, then: Then, least: number): MatchedPair[] {
  const waits = then.notes.map(({ paper, key, units }) => ({
    ...{ paper, key, units },
  }));
  return then.pairs.flatMap((x) => {
    const parts: { units: number; other?: string }[] = [];
    let left = x.units;
    for (const n of waits) {
      const units = n.key === x.backKey ? Math.min(left, n.units) : 0;
      if (!(units > 0)) continue;
      left = near(left - units);
      n.units = near(n.units - units);
      parts.push({ units, other: n.paper.name });
    }
    if (left > 0) parts.push({ units: left });
    const [item] = x.backKey.split('\u0000');
    const days = [x.note, x.back, x.by].map(dayOf).sort();
    return parts.flatMap(({ units, other }) => {
      const value = (x.value * units) / x.units;
      const isMixed = then.mixed.has(
        x.backKey.slice(0, x.backKey.lastIndexOf('\u0000'))
      );
      if (!isMixed && !(Math.abs(value) > least)) return [];
      return [
        {
          ...{ note: x.note.name, back: x.back.name, item, units },
          receipt: String(x.back.returnAgainst ?? ''),
          party: String(x.note.party ?? ''),
          ...{ date: days[2], backDate: dayOf(x.back) },
          ...{ rate: priceOf(x.backKey), price: priceOf(x.noteKey) },
          ...(isMixed
            ? {}
            : { amount: fyo.pesa(value.toFixed(decimalsOf(fyo))) }),
          ...(other ? { other } : {}),
        },
      ];
    });
  });
}

const byDay = (
  a: { name: string; date: string },
  b: { name: string; date: string }
) => (a.date + a.name < b.date + b.name ? -1 : 1);

export async function waitingNotes(fyo: Fyo, toDate: string): Promise<Waiting> {
  const account = receivedNotBilledAccount(fyo);
  if (!account) return { notes: [], backs: [], before: new Map() };
  const out = await waitingOn(
    fyo,
    account,
    toDate,
    await allPapers(fyo, toDate)
  );
  // Issue 472: a bill and a receipt of one order, neither made from the other.
  const byOrder = await papersByOrder(fyo, liveIn(fyo), toDate);
  if (!byOrder) return out;
  const { notes, backs } = await waitingOn(fyo, account, toDate, byOrder);
  out.backs = [...out.backs, ...backs].sort(byDay);
  const billOf = new Map(
    byOrder.notes.map((n) => [n.name, String(n.returnAgainst)])
  );
  const waits = new Map<string, number>();
  const keyOf = (n: WaitingNote, item: string) =>
    `${billOf.get(n.name)!}\u0000${item}`;
  for (const n of notes)
    for (const g of n.goods)
      waits.set(
        keyOf(n, g.item),
        near((waits.get(keyOf(n, g.item)) ?? 0) + g.units)
      );
  // No more than came and isn't billed: a note for goods that never came has
  // none to send back.
  const isHere = (n: WaitingNote) =>
    n.goods.every(
      (g) =>
        waits.get(keyOf(n, g.item))! <=
        byOrder.over(billOf.get(n.name)!, g.item)
    );
  out.notes = [...out.notes, ...notes.filter(isHere)].sort(byDay);
  const hidden = notes.filter((n) => !isHere(n));
  if (hidden.length) out.hidden = hidden;
  return out;
}

const asDay = ({ paper }: Open) => ({ name: paper.name, date: dayOf(paper) });

async function waitingOn(
  fyo: Fyo,
  account: string,
  toDate: string,
  papers: (Papers & Partial<Pick<OrderPapers<Paper>, 'isForAll'>>) | null
): Promise<Waiting> {
  const pairs: MatchedPair[] = [];
  const out: Waiting = { notes: [], backs: [], before: new Map() };
  const asked: { other: Back; of: Open[] }[] = [];
  /** By group of papers: what went back, and how it is named. */
  const sent: { backs: Open[]; name: (of: Open[]) => Promise<void> }[] = [];
  if (!papers) return out;
  const { of: on, least, receiptOf } = await reader(fyo, account, papers);
  for (const group of delivered(papers.receipts, papers.bills)) {
    const { its, events, read } = on(group);
    const then = read(toDate);
    pairs.push(...pairsIn(fyo, then, least));
    // Goods that went back before their bill are asked about whichever way their
    // amount points: a debit note for dearer ones can have been taken for some.
    const isOpen = (o: Open) =>
      o.value > least || (!!o.bill && o.units > 0 && Math.abs(o.value) > least);
    if (![...then.notes, ...then.backs].some(isOpen)) continue;
    const now = events.some((e) => dayOf(e.paper) > toDate)
      ? read('9999-12-31')
      : then;
    const base = (of: Open[]) => {
      const [{ paper }] = of;
      return {
        name: paper.name,
        date: dayOf(paper),
        party: String(paper.party ?? ''),
        receipt:
          group.find((r) => r.name === paper.returnAgainst)?.name ??
          receiptOf(group, of[0]).name,
        goods: goodsIn(of),
        amount: fyo.pesa(
          of.reduce((a, o) => a + hereOf(o), 0).toFixed(decimalsOf(fyo))
        ),
      };
    };
    const later = (paper: Paper, side: 'notes' | 'backs') => [
      ...new Map(
        now[side]
          .concat(now.done)
          .filter((o) => o.paper.name === paper.name)
          .flatMap((o) => o.with)
          .filter((x) => dayOf(x) > toDate)
          .map((x) => [x.name, { name: x.name, date: dayOf(x) }])
      ).values(),
    ];
    neverCame(then.notes, then.short);
    for (const of of byPaper(then.notes, least)) {
      const free = then.free.flatMap(({ key: _, ...x }) =>
        of.some((o) => o.key.startsWith(`${x.item}\u0000`)) ? [x] : []
      );
      asked.push(...free.map((other) => ({ other, of })));
      out.notes.push({
        ...base(of),
        later: later(of[0].paper, 'notes'),
        others: [
          ...of.flatMap((o) =>
            (o.maybe ?? []).flatMap(({ of: { key: _, ...x }, units }) =>
              units > 0 ? [{ ...x, units, isSame: true as const }] : []
            )
          ),
          ...free,
        ],
      });
    }
    const backs: Open[] = [];
    for (const o of then.backs) {
      const on =
        o.bill && !later(o.paper, 'backs').length
          ? await onItsBill(fyo, o, papers.isForAll)
          : null;
      if (on?.isLeftOff) continue;
      // An amount that is named stays named, also where Month end asks. With
      // none left it would ask of a bill for all as well: not met so far.
      backs.push(on?.isAsked ? { ...o, isAsked: true } : o);
      if (on?.isAsked || (on?.isOnIt && o.value <= least))
        out.before.set(on.of, (out.before.get(on.of) ?? 0) + o.value);
    }
    sent.push({
      backs,
      name: async (of) => {
        const ifOn = of.flatMap((o) =>
          o.isAsked ? [{ item: o.key.split('\u0000')[0], bill: o.bill! }] : []
        );
        out.backs.push({
          ...base(of),
          ...(await owedFor(fyo, its, of)),
          later: later(of[0].paper, 'backs'),
          ...(ifOn.length ? { ifOn } : {}),
        });
      },
    });
  }
  // Not those whose replacement came from the order: of all bills together, as
  // two of them can be of one order.
  const all = sent
    .flatMap(({ backs }) => backs)
    .sort((a, b) => byDay(asDay(a), asDay(b)));
  const left = await stillMissing(
    fyo,
    all.map((o) => ({
      name: o.paper.name,
      item: o.key.split('\u0000')[0],
      units: o.units,
    })),
    toDate
  );
  const missing = new Map(all.map((o, i) => [o, left[i]]));
  for (const { backs, name } of sent) {
    const its = backs.flatMap((o) => {
      const units = missing.get(o)!;
      return units > 0
        ? [{ ...o, units, value: (o.value * units) / o.units }]
        : [];
    });
    const inOrder = its.sort((a, b) => byDay(asDay(a), asDay(b)));
    for (const of of byPaper(inOrder, least)) await name(of);
  }
  await countLeft(fyo, toDate, out.notes);
  await nameSince(fyo, asked);
  const byNote = (x: MatchedPair, y: MatchedPair) =>
    x.date + x.note < y.date + y.note ? -1 : 1;
  const { notes, backs, before } = out;
  return {
    notes: notes.sort(byDay),
    backs: backs.sort(byDay),
    before,
    ...(pairs.length ? { pairs: pairs.sort(byNote) } : {}),
  };
}

/**
 * Issue 425: goods that had gone back before their bill. `isLeftOff`: its
 * prices say that they aren't on it. `isAsked`: they don't, and it has more
 * than stayed, so Month end asks whether they are. `isOnIt`: it has as many as
 * came and no other bill has, so it is read as one for all of them. Nobody can
 * tell new ones that come in their place; the bill's own page asks.
 */
async function onItsBill(
  fyo: Fyo,
  { bill: name, key }: Open,
  /** Issue 379: of a bill that was made from the order, and names no receipt. */
  isForAll?: OrderPapers<Paper>['isForAll']
) {
  const [item, batch, price] = key.split('\u0000');
  if (isForAll) {
    const isOnIt = isForAll(name!, item);
    return {
      of: `${name!}\u0000${item}`,
      ...{ isLeftOff: false, isAsked: !isOnIt, isOnIt },
    };
  }
  const bill = (await fyo.doc.getDoc(PurchaseInvoice, name)) as Invoice;
  const back = (await wentBackBefore(bill)).find(
    (x) => x.item === item && x.batch === (batch ?? '')
  );
  const far = (p: { price: number }) => Math.abs(p.price - Number(price));
  const parts = [...(back?.parts ?? [])];
  if (price !== undefined) parts.sort((x, y) => far(x) - far(y)).splice(1);
  const isAll = !!back && near(back.billed) === near(back.stayed + back.units);
  return {
    of: `${name!}\u0000${item}`,
    isLeftOff: parts.length > 0 && parts.every((p) => p.isLeftOff),
    isAsked: !!back && !isAll && back.billed > back.stayed,
    isOnIt: isAll,
  };
}

/** What a document that isn't posted finds on its receipt. */
export interface OnReceipt {
  /** Of goods the receipt has at several prices: whose price a line has. */
  keyOf: (
    item: string,
    batch: string,
    rate: number,
    units: number,
    /** Of a goods return: the receipt that its goods came on. */
    receipt?: string
  ) => string | null;
  /** Came in and are here, with no bill for them, by that key. */
  open: Map<string, number>;
  /** Posted debit notes that wait for their goods. */
  notes: { name: string; key: string; units: number }[];
  /** Went back after a bill, with no debit note yet. */
  backs: { name: string; key: string; units: number }[];
  /** Went back with no bill for them. */
  free: (Back & { key: string })[];
  /** Debit notes that count as those of goods at another price. */
  pairs: { note: string; back: string }[];
  /** Goods whose pairs have no amount of their own. */
  mixed: Set<string>;
  /** Not posted yet: goods returns without a debit note, and debit notes. */
  drafts: { backs: Drafted[]; notes: Drafted[] };
}
/** One line of a draft, by the price it has. */
interface Drafted {
  name: string;
  key: string;
  units: number;
}

export async function onReceipt(
  fyo: Fyo,
  name: string
): Promise<OnReceipt | null> {
  const account = receivedNotBilledAccount(fyo);
  const live = liveIn(fyo);
  const [receipt] = account ? await live(PurchaseReceipt, { name }) : [];
  if (!account || !receipt || receipt.returnAgainst) return null;
  // Issue 415: with the other deliveries of its bills, as Month end reads it.
  const { receipts, bills } = await withDeliveries(live, [receipt]);
  const [group] = delivered(receipts, bills);
  const against = [
    'in',
    named(
      bills.filter((b) => isLinked(receipt, b)),
      'name'
    ),
  ];
  const { of, atBill } = await reader(fyo, account, {
    receipts: group,
    bills,
    notes: bills.length
      ? await live(PurchaseInvoice, {
          returnAgainst: ['in', named(bills, 'name')],
        })
      : [],
    backs: await live(PurchaseReceipt, {
      returnAgainst: ['in', named(group, 'name')],
    }),
  });
  const { notes, backs, free, open, mixed, ...its } =
    of(group).read('9999-12-31');
  const keyOf: OnReceipt['keyOf'] = (item, batch, rate, units, from) => {
    const row: Row = { item, batch, rate, quantity: units };
    if (from) atBill(from, [row]);
    return its.keyOf(item, batch, Number(row.rate), units);
  };
  return {
    keyOf,
    open,
    notes: notes
      .filter((o) => !o.maybe)
      .map((o) => ({
        name: o.paper.name,
        key: o.key,
        units: o.units,
      })),
    backs: backs.map((o) => ({
      name: o.paper.name,
      key: o.key,
      units: o.units,
    })),
    free,
    mixed,
    pairs: its.pairs.map((x) => ({ note: x.note.name, back: x.back.name })),
    drafts: {
      backs: await drafted(PurchaseReceipt, { returnAgainst: name }),
      notes: bills.length
        ? await drafted(PurchaseInvoice, { returnAgainst: against })
        : [],
    },
  };

  async function drafted(
    schemaName: string,
    of: Record<string, unknown>
  ): Promise<Drafted[]> {
    const papers = new Map(
      (await live(schemaName, { ...of, submitted: false }))
        .filter((p) => schemaName === PurchaseInvoice || !p.backReference)
        .map((p) => [p.name, p])
    );
    if (!papers.size) return [];
    const lines = (await fyo.db.getAllRaw(`${schemaName}Item`, {
      fields: ['parent', 'item', 'batch', 'quantity', 'rate'],
      filters: { parent: ['in', [...papers.keys()]] },
      orderBy: 'idx',
      order: 'asc',
    })) as Row[];
    return lines.flatMap((l) => {
      const paper = papers.get(String(l.parent))!;
      const units = unitsOf(l);
      const [item, batch] = [String(l.item), String(l.batch ?? '')];
      const from =
        schemaName === PurchaseReceipt
          ? String(paper.returnAgainst)
          : undefined;
      const key = keyOf(item, batch, rateOf(paper, l), units, from);
      return key ? [{ name: paper.name, key, units }] : [];
    });
  }
}

/**
 * Issue 428: a goods receipt made from a bill has the bill's own cost of each unit: with
 * its VAT when that can't be deducted, and less its discount. The bill and its
 * debit notes say the price without them, and so does another receipt of the
 * same bill. For the lines of such a receipt, or of its goods returns: the
 * bill's price, and what theirs was as `paid`. Not for a receipt with a line at
 * none of the bill's costs: what it was changed to isn't known.
 *
 * What this returns changes the rows that it is given: everything that reads
 * them here compares one price. They are this reader's own, not a document's.
 */
async function billPrices(
  fyo: Fyo,
  receipts: Paper[],
  bills: Paper[],
  came: Map<string, Row[]>,
  least: number
) {
  type At = { goods: string; price: number; paid: number };
  const isAt = (l: Row) => (x: At) =>
    x.goods === goodsOf(l) &&
    isPrice(x.paid, Number(l.rate ?? 0), unitsOf(l), least);
  const of = new Map<string, At[]>();
  const known = new Set(named(bills, 'name'));
  const from = receipts.filter((r) => known.has(String(r.backReference)));
  for (const name of named(from, 'backReference')) {
    const bill = (await fyo.doc.getDoc(PurchaseInvoice, name)) as Invoice;
    const posted = new Map(
      (await receiptLineAmounts(bill)).map((x) => [x.row, x.posted.float])
    );
    const by = Number(bill.exchangeRate ?? 1) || 1;
    const its = (bill.items ?? []).flatMap((l): At[] => {
      const units = Number(l.quantity ?? 0);
      if (!units) return [];
      const price = (l.rate?.float ?? 0) * by;
      // The receipt has it rounded to whole đồng, and no document says by how
      // much: goods of a bill in dollars stay as they were read before.
      const isRounded =
        Math.abs(price - Math.round(price / least) * least) > 1e-6;
      if (by !== 1 && isRounded) return [];
      // Only lines that post other than their price have an amount there.
      const amount = posted.get(l.name!) ?? price * units;
      const goods = goodsOf(l as unknown as Row);
      return [{ goods, price, paid: amount / units }];
    });
    for (const r of from)
      if (r.backReference === name) {
        const lines = came.get(r.name) ?? [];
        if (lines.every((l) => its.some(isAt(l)))) of.set(r.name, its);
      }
  }
  return (receipt: string, lines: Row[]) => {
    for (const l of lines) {
      // Read before: `rate` is the bill's already.
      if (l.paid !== undefined) continue;
      const its = (of.get(receipt) ?? []).filter(isAt(l));
      const prices = new Set(its.map((x) => x.price));
      // Lines at several prices can cost the same: then it stays as it is.
      if (prices.size === 1)
        Object.assign(l, { rate: its[0].price, paid: l.rate });
    }
  };
}

/** The papers of one receipt in the order they posted. */
function walk(
  came: Row[],
  events: { kind: Kind; paper: Paper }[],
  linesOf: (e: { kind: Kind; paper: Paper }) => Row[],
  values: Map<string, number>,
  /** What each bill or note put on other goods, at another price. */
  moved: Map<string, number>,
  /** The same of each goods return. */
  movedBack: Map<string, number>,
  /** Of a note's line: the VAT less the discount of each unit. */
  partOf: Map<string, number>,
  /** What a note's line posted, where nothing came of some of its goods. */
  apartOf: Map<string, number>,
  least: number,
  /** The receipts of a later day: by then their goods hadn't come. */
  late: Set<string>
) {
  const isSame = (a: number, b: number, units: number) =>
    isPrice(a, b, units, least);
  const prices = new Map<string, Map<number, number>>();
  const lateAt = new Map<string, number>();
  for (const l of came) {
    if (late.has(String(l.parent)))
      for (const k of [goodsOf(l), `${goodsOf(l)}\u0000${Number(l.rate ?? 0)}`])
        lateAt.set(k, near((lateAt.get(k) ?? 0) + unitsOf(l)));
    const at = prices.get(goodsOf(l)) ?? new Map<number, number>();
    const price = Number(l.rate ?? 0);
    prices.set(goodsOf(l), at.set(price, (at.get(price) ?? 0) + unitsOf(l)));
  }
  // By price only where every paper of these goods is at one of them.
  const rated = events.flatMap((e) =>
    linesOf(e).map((l) => ({ l, rate: rateOf(e.paper, l) }))
  );
  const isPriced = (goods: string) => {
    const its = [...(prices.get(goods)?.keys() ?? [])];
    return (
      its.length > 1 &&
      rated.every(
        ({ l, rate }) =>
          goodsOf(l) !== goods || its.some((p) => isSame(p, rate, unitsOf(l)))
      )
    );
  };
  /** What waits so far. */
  let now: State = {
    open: new Map(),
    short: new Map(),
    notes: [],
    backs: [],
    done: [],
    free: [],
    pairs: [],
    mixed: new Set(),
  };
  /** The receipt's price for each: the average where prices aren't told. */
  const worth = new Map<string, number>();
  const byPrice = new Map<string, boolean>();
  for (const [goods, its] of prices) {
    byPrice.set(goods, isPriced(goods));
    for (const [price, units] of its) {
      const key = byPrice.get(goods) ? `${goods}\u0000${price}` : goods;
      const had = now.open.get(key) ?? 0;
      const sum = had * (worth.get(key) ?? 0) + units * price;
      now.open.set(key, near(had + units));
      worth.set(key, sum / (had + units || 1));
    }
  }
  const keyFor = (paper: Paper, l: Row) => {
    const goods = goodsOf(l);
    if (!byPrice.get(goods)) return goods;
    const price = [...prices.get(goods)!.keys()].find((p) =>
      isSame(p, rateOf(paper, l), unitsOf(l))
    );
    return `${goods}\u0000${price!}`;
  };

  /** Of one paper: what its units settled, by what waited. */
  type Settled = { with: Open; units: number; value: number }[];
  let settled = 0;
  /** What the units it matched at another price differ by. */
  let differs = 0;
  const settle = (
    list: Open[],
    such: (key: string, o?: Open) => boolean,
    paper: Paper,
    wanted: number,
    out: Settled
  ) => {
    for (const o of list) {
      const units = Math.min(wanted, o.units);
      if (!such(o.key, o) || !(units > 0)) continue;
      const value = (o.value * units) / o.units;
      wanted = near(wanted - units);
      o.units = near(o.units - units);
      o.value -= value;
      o.with.push(paper);
      // Those are nobody's again.
      let its = o.maybe ? units : 0;
      for (const m of o.maybe ?? []) {
        const back = Math.min(its, m.units);
        its = near(its - back);
        m.units = near(m.units - back);
        m.of.units = near(m.of.units + back);
      }
      if (!o.units) now.done.push(o);
      settled += value;
      out.push({ with: o, units, value });
    }
    return wanted;
  };
  /**
   * With these lines of a bill, every unit that came in is billed or went back:
   * then it leaves out what went back, whatever the goods returns said. Not
   * while goods that had a bill when they went back wait for their note.
   */
  const closedBy = (lines: Row[]) =>
    [...prices.keys()].filter((goods) => {
      const its = lines.filter((l) => goodsOf(l) === goods);
      const back = now.backs.filter((o) => o.units > 0 && isOf(goods, o.key));
      const here = [...now.open].filter(([k]) => isOf(goods, k));
      // A note took as many off their bill again.
      const same = now.notes.filter((o) => o.maybe && isOf(goods, o.key));
      const left = total(here.map(([, units]) => ({ units }))) + total(same);
      const units = its.reduce((a, l) => a + unitsOf(l), 0);
      return (
        its.length > 0 &&
        back.every((o) => o.isLater) &&
        near(left - units) === total(back)
      );
    });
  const allGone = (key: string, units: number) => {
    for (const x of now.pairs) {
      const its = x.backKey === key ? Math.min(units, x.units) : 0;
      if (!(its > 0)) continue;
      x.value -= (x.value * its) / x.units;
      x.units = near(x.units - its);
      units = near(units - its);
    }
  };
  /**
   * Issue 452. The goods of an earlier pair's note go back now, or the debit
   * note for its goods comes: the two that are left are the pair then. At the
   * same price they are each other's, and nothing is off.
   */
  const pairUp = (one: Pair) => {
    for (const had of [...now.pairs]) {
      const isBack = had.noteKey === one.backKey;
      if (!isBack && had.backKey !== one.noteKey) continue;
      const units = Math.min(had.units, one.units);
      if (!(units > 0)) continue;
      const part = (x: Pair) => (x.value * units) / x.units;
      const value = part(had) + part(one);
      for (const x of [had, one]) {
        x.value -= part(x);
        x.units = near(x.units - units);
      }
      const { note, noteKey } = isBack ? one : had;
      const { back, backKey } = isBack ? had : one;
      if (noteKey !== backKey)
        pairUp({ note, noteKey, back, backKey, units, value, by: one.by });
    }
    if (one.units > 0) now.pairs.push(one);
  };
  /**
   * One document. `isOld`: matched as before issue 379, also with goods at
   * another price that no bill was for; a bill: it closes the receipt.
   */
  const add = ({ kind, paper }: typeof events[number], isOld: boolean) => {
    const { open, short, notes, backs, free } = now;
    const lines = linesOf({ kind, paper });
    settled = 0;
    differs = 0;
    const out: Settled = [];
    const rest: Open[] = [];
    const made: Pair[] = [];
    /** Of a bill: goods that had gone back, and their value. */
    let gone = 0;
    /** Of a note: the value of goods of which nothing ever came. */
    let apart = 0;
    const closing = kind === 'bill' && isOld ? closedBy(lines) : [];
    if (kind === 'bill' && isOld && !closing.length) return Infinity;
    for (const l of lines) {
      const key = keyFor(paper, l);
      if (!open.has(key)) {
        apart += apartOf.get(String(l.name)) ?? unitsOf(l) * rateOf(paper, l);
        continue;
      }
      const goods = goodsOf(l);
      const isIts = (k: string) => k === key;
      const isOther = (k: string) =>
        k !== key && k.startsWith(`${goods}\u0000`);
      const never = open.get(key)!;
      let left = unitsOf(l);
      if (kind === 'bill') {
        open.set(key, Math.max(0, near(never - left)));
        // Billed again: that note is settled without its goods.
        left = settle(notes, isIts, paper, near(left - never), out);
        // Or it is for goods that had gone back: their debit note is missing.
        for (const such of [isIts, isOther])
          for (const f of free) {
            const units = closing.includes(goods) ? 0 : Math.min(f.units, left);
            const from = events.find((x) => x.paper.name === f.name);
            if (!such(f.key) || !(units > 0) || !from) continue;
            left = near(left - units);
            f.units = near(f.units - units);
            const value = units * worth.get(key)!;
            gone += value;
            // Now a debit note at another price can have been for them.
            const met: Settled = [];
            const more = settle(
              notes,
              (k, o) => isOther(k) && !o?.maybe,
              paper,
              units,
              met
            );
            for (const x of met)
              differs += x.units * (worth.get(f.key)! - worth.get(x.with.key)!);
            if (!(more > 0)) continue;
            const part = (value * more) / units;
            const its = { key: f.key, units: more, value: part, with: [] };
            const waits: Open = {
              ...{ paper: from.paper, isLater: true, ...its },
              bill: paper.name,
            };
            backs.push(waits);
            rest.push(waits);
          }
        if (left > 0 && !closing.includes(goods))
          short.set(key, near((short.get(key) ?? 0) + left));
        continue;
      }
      // As the postings match them: at its own price first, then at another.
      const [waiting, own] = kind === 'note' ? [backs, notes] : [notes, backs];
      const isOwn = (k: string, o?: Open) => isIts(k) && !o?.maybe;
      // A goods return first with the debit note it was entered for: by price
      // alone it can meet two notes, and the next return then has none left.
      // Its own note, also where a bill could still say otherwise (`maybe`).
      const isFor = (k: string, o?: Open) =>
        kind === 'back' && isIts(k) && o?.paper.name === paper.backReference;
      const start = out.length;
      left = settle(waiting, isFor, paper, left, out);
      left = settle(waiting, isOwn, paper, left, out);
      const maybe: NonNullable<Open['maybe']> = [];
      if (kind === 'note')
        for (const f of free) {
          const units = Math.min(f.units, left);
          if (!isIts(f.key) || !(units > 0)) continue;
          left = near(left - units);
          f.units = near(f.units - units);
          maybe.push({ of: f, units });
        }
      // No bill was for them, so its VAT or discount isn't on the account.
      const part = partOf.get(String(l.name)) ?? 0;
      differs -= total(maybe) * part;
      const isFree = (k: string, o?: Open) => isOther(k) && !o?.maybe;
      const at = (k: string) => worth.get(k)! - worth.get(key)!;
      // Issue 379: those that no bill was for aren't another price's.
      const same = total(notes.filter((o) => isIts(o.key) && o.maybe));
      const none =
        kind === 'back' && !isOld ? Math.min(left, near(never + same)) : 0;
      const others = new Set(
        waiting.flatMap((o) => (o.units > 0 && isFree(o.key, o) ? [o.key] : []))
      );
      const from = out.length;
      left = near(
        none + settle(waiting, isFree, paper, near(left - none), out)
      );
      if (others.size > 1) now.mixed.add(goods);
      for (const x of out.slice(from)) {
        const value = x.units * at(x.with.key);
        differs += value;
        const mine = { paper, key };
        const its = { paper: x.with.paper, key: x.with.key };
        const [note, back] = kind === 'note' ? [mine, its] : [its, mine];
        // With the VAT that the note has on the account, where it has it.
        const own = x.units * worth.get(x.with.key)!;
        const more = kind === 'back' && own ? x.value / own : 1;
        made.push({
          ...{ note: note.paper, noteKey: note.key },
          ...{ back: back.paper, backKey: back.key },
          ...{ units: x.units, by: paper },
          value: kind === 'note' ? value : -value * more,
        });
      }
      left = settle(waiting, isIts, paper, left, out);
      // Issue 452: with both debit notes and as many goods returns, one of each
      // has gone in the end, whichever went first.
      if (kind === 'back')
        for (const x of out.slice(start))
          if (x.with.key === key) allGone(key, x.units);
      if (kind === 'note' && isOld)
        for (const f of free) {
          const units = Math.min(f.units, left);
          if (!isOther(f.key) || !(units > 0)) continue;
          left = near(left - units);
          f.units = near(f.units - units);
          open.set(f.key, near(open.get(f.key)! + units));
          settled += units * worth.get(f.key)!;
          differs += units * (at(f.key) - part);
        }
      const units = kind === 'back' ? Math.min(left, never) : 0;
      if (units > 0) {
        const { name } = paper;
        const rate = Number(l.paid ?? l.rate ?? 0);
        open.set(key, near(never - units));
        left = near(left - units);
        settled += units * worth.get(key)!;
        free.push({ key, name, item: String(l.item), units, rate });
      }
      const isOpen = { units: left };
      const isMaybe = { units: total(maybe), maybe };
      for (const x of [isMaybe, isOpen]) {
        if (!(x.units > 0)) continue;
        // Its amount until the paper's own is known.
        const value = x.units * worth.get(key)!;
        const its = { paper, key, value, with: [], ...x };
        own.push(its);
        rest.push(its);
      }
    }
    if (kind === 'bill') {
      for (const goods of closing) {
        for (const k of open.keys()) if (isOf(goods, k)) open.set(k, 0);
        for (const o of backs)
          if (o.units > 0 && isOf(goods, o.key)) {
            Object.assign(o, { units: 0, value: 0 });
            o.with.push(paper);
            now.done.push(o);
          }
      }
      const swapped = moved.get(paper.name) ?? 0;
      // The bill's VAT in the cost, or its discount, on goods that are gone is
      // on the account too: their debit note takes it off again.
      // Not where a price is known from the receipt for the rest alone (issue
      // 428): then the VAT or discount of those is on the account as well.
      const cameAt = (l: Row, rate: number) =>
        came.some(
          (x) =>
            goodsOf(x) === goodsOf(l) &&
            isSame(Number(x.paid ?? x.rate ?? 0), rate, unitsOf(l))
        );
      const isAtPrices = lines.every((l) => {
        const [price, rate] = [worth.get(keyFor(paper, l)), rateOf(paper, l)];
        return (
          price !== undefined &&
          isSame(price, rate, unitsOf(l)) &&
          cameAt(l, rate)
        );
      });
      const asked = lines.reduce(
        (a, l) => a + unitsOf(l) * rateOf(paper, l),
        0
      );
      const more = swapped - asked - (values.get(paper.name) ?? 0);
      if (isAtPrices && gone > 0)
        for (const o of rest) o.value += (more * o.value) / gone;
      return closing.length ? 0 : Math.abs(swapped - differs);
    }
    // What it posted, less what that settled, is what it leaves; or, where
    // more waited than it is for, what those still have.
    const its = (values.get(paper.name) ?? 0) - apart - settled;
    const all = rest.reduce((a, o) => a + o.value, 0);
    for (const o of rest) o.value = all ? (its * o.value) / all : 0;
    const more = out.find((x) => x.with.units > 0);
    if (!rest.length && more) more.with.value -= its;
    // At average cost what a goods return moves has more in it than that.
    const [mine, off] = [moved.get(paper.name) ?? 0, Math.abs(its - all)];
    const sum = made.reduce((a, x) => a + x.value, 0);
    // One that an earlier version posted moved nothing.
    const isMoved = kind === 'back' ? off <= least : Math.abs(mine) > least;
    if (!isOld && isMoved)
      for (const x of made) {
        if (kind === 'note' && sum) x.value *= mine / sum;
        pairUp(x);
      }
    return kind === 'back' ? off : Math.abs(mine - differs);
  };
  const isSeveral = [...byPrice.values()].some(Boolean);
  for (const e of events) {
    // Its rows say what it moved, so whether an earlier version posted it.
    const before = isSeveral ? copyOf(now) : null;
    const off = add(e, false);
    if (!before || !(off > least)) continue;
    const its = now;
    now = copyOf(before);
    if (add(e, true) < off - least) continue;
    now = its;
  }
  const { notes, backs, done, free, pairs } = now;
  const waits = (list: Open[]) => list.filter((o) => o.units > 0);
  // Of those that come later, what is billed already.
  const short = new Map(now.short);
  for (const [key, units] of now.open) {
    const more = near((lateAt.get(key) ?? 0) - units);
    if (more > 0) short.set(key, near((short.get(key) ?? 0) + more));
  }
  const keyOf = (item: string, batch: string, rate: number, units: number) => {
    const goods = goodsOf({ item, batch });
    if (!byPrice.get(goods)) return null;
    const its = [...prices.get(goods)!.keys()];
    const price = its.find((p) => isSame(p, rate, units));
    return price === undefined ? null : `${goods}\u0000${price}`;
  };
  return {
    keyOf,
    open: now.open,
    short,
    notes: waits(notes),
    backs: waits(backs),
    done,
    free: free.filter((f) => f.units > 0),
    pairs: pairs.filter((x) => x.units > 0),
    mixed: now.mixed,
  };
}

/** Its documents stay the same ones; what waits is copied, each once. */
function copyOf(now: State): State {
  const free = new Map(now.free.map((f) => [f, { ...f }]));
  const its = (list: Open[]) =>
    list.map((o) => ({
      ...o,
      with: [...o.with],
      ...(o.maybe
        ? { maybe: o.maybe.map((m) => ({ ...m, of: free.get(m.of) ?? m.of })) }
        : {}),
    }));
  return {
    open: new Map(now.open),
    short: new Map(now.short),
    notes: its(now.notes),
    backs: its(now.backs),
    done: its(now.done),
    free: [...free.values()],
    pairs: now.pairs.map((x) => ({ ...x })),
    mixed: new Set(now.mixed),
  };
}

const rateOf = (paper: Paper, l: Row) =>
  Number(l.rate ?? 0) * (Number(paper.exchangeRate ?? 1) || 1);
/** `least`: the smallest amount of the books' currency. */
const isPrice = (a: number, b: number, units: number, least: number) =>
  Math.abs(a - b) * Math.max(1, units) <= Math.min(0.01, least) ||
  Math.abs(a - b) < 1e-9 * a;

function byPaper(all: Open[], least: number): Open[][] {
  const by = new Map<string, Open[]>();
  for (const o of all)
    by.set(o.paper.name, [...(by.get(o.paper.name) ?? []), o]);
  return [...by.values()].filter(
    (of) => of.reduce((a, o) => a + o.value, 0) > least * (of.length + 1)
  );
}

/**
 * A debit note's units that can be for goods that were billed and never came,
 * the earliest note first.
 */
function neverCame(notes: Open[], short: Map<string, number>) {
  const left = new Map(short);
  for (const o of notes) {
    const never = Math.min(o.units, left.get(o.key) ?? 0);
    if (!(never > 0)) continue;
    o.never = never;
    left.set(o.key, near(left.get(o.key)! - never));
  }
}

/** What it has on the account: the bill's amount for `never` is there too. */
const hereOf = (o: Open) => (o.value * (o.units - (o.never ?? 0))) / o.units;

function goodsIn(of: Open[]): WaitingGoods[] {
  const by = new Map<string, { units: number; never: number }>();
  for (const { key, units, never } of of) {
    const [item] = key.split('\u0000');
    const had = by.get(item) ?? { units: 0, never: 0 };
    by.set(item, {
      units: near(had.units + units),
      never: near(had.never + (never ?? 0)),
    });
  }
  return [...by].map(([item, { units, never }]) => ({
    item,
    units,
    ...(never ? { never } : {}),
  }));
}

/**
 * What `bills` have for these goods, less any discount: `owed` with VAT, and
 * `amount` without the VAT that can be deducted. By the lines at the price that
 * the goods came at; with none, or too few, by all lines of the item. The same
 * where the bill has more at that price than came, and as many at a new one: they
 * can be on either. `isAverage`: those lines don't have one amount for each unit,
 * so nobody can tell which one it is.
 */
async function owedFor(
  fyo: Fyo,
  bills: Paper[],
  of: Open[]
): Promise<
  Pick<BackWithoutNote, 'amount' | 'owed' | 'isPaid' | 'open' | 'isAverage'>
> {
  const least = 10 ** -decimalsOf(fyo);
  let owed = 0;
  let amount = 0;
  let isAverage = false;
  /** What is unpaid of each bill that has some of them. */
  const unpaid = new Map<string, number>();
  const read = [];
  for (const { name } of bills) {
    const bill = (await fyo.doc.getDoc(PurchaseInvoice, name)) as Invoice;
    const isCost = await vatGoesToCost(bill);
    const lines = [];
    for (const l of bill.items ?? []) {
      const amount = (l.amount as Money).float;
      const off = l.setItemDiscountAmount
        ? l.itemDiscountAmount?.float ?? 0
        : (amount * Number(l.itemDiscountPercent ?? 0)) / 100;
      const tax = l.tax ? await bill.getTax(l.tax) : null;
      const rate = ((tax?.details ?? []) as TaxDetail[]).reduce(
        (a, d) => a + (d.rate ?? 0),
        0
      );
      const total = (amount - off) * (1 + rate / 100);
      const net = isCost ? total : amount - off;
      lines.push({ goods: goodsOf(l as unknown as Row), total, net, l });
    }
    // Its own total has a discount on the whole bill, and the books' currency.
    const all = lines.reduce((a, l) => a + l.total, 0);
    const scale = all ? (bill.baseGrandTotal as Money).float / all : 0;
    const left = bill.outstandingAmount?.float ?? 0;
    const by = Number(bill.exchangeRate ?? 1) || 1;
    read.push({ lines, scale, name, by, left });
  }
  for (const o of of) {
    const [item, batch] = o.key.split('\u0000');
    const { price, least: need, lines: came } = await cameAt(fyo, o, of);
    const its = read.flatMap(({ lines, ...bill }) =>
      lines
        .filter(({ goods }) => goods === `${item}\u0000${batch}`)
        .map((x) => ({ ...x, ...bill }))
    );
    const isAt = (rate: number, { l, by }: typeof its[number]) =>
      isPrice(
        rate,
        (l.rate as Money).float * by,
        Number(l.quantity ?? 0),
        least
      );
    const at = its.filter((x) => price !== null && isAt(price, x));
    const unitsIn = (lines: typeof its) =>
      lines.reduce((a, x) => a + Number(x.l.quantity ?? 0), 0);
    const cameAtIt = total(came.filter((c) => c.rate === price));
    const atNew = its.filter((x) => !came.some((c) => isAt(c.rate, x)));
    const isEither =
      unitsIn(at) > cameAtIt + 1e-6 && unitsIn(atNew) + 1e-6 >= cameAtIt;
    const isTheirs = at.length && unitsIn(at) + 1e-6 >= need && !isEither;
    const mine = isTheirs ? at : its;
    const units = unitsIn(mine);
    const sum = mine.reduce((a, x) => a + x.total * x.scale, 0);
    owed += units ? (sum * o.units) / units : 0;
    const net = mine.reduce((a, x) => a + x.net * x.scale, 0);
    amount += units ? (net * o.units) / units : 0;
    const each = mine.flatMap((x) => {
      const n = Number(x.l.quantity ?? 0);
      return n ? [(x.total * x.scale) / n] : [];
    });
    // Apart by more than their rounding can be, for all the units together.
    if ((Math.max(...each) - Math.min(...each)) * o.units > 2 * least)
      isAverage = true;
    for (const x of mine) unpaid.set(x.name, Math.max(0, x.left));
  }
  const open = [...unpaid.values()].reduce((a, n) => a + n, 0);
  const money = (n: number) => fyo.pesa(n.toFixed(decimalsOf(fyo)));
  return {
    amount: money(amount),
    owed: money(owed),
    ...(isAverage ? { isAverage } : {}),
    isPaid: !(open > 0),
    ...(open > 0 && open + least < owed ? { open: money(open) } : {}),
  };
}

/**
 * The price at which these goods came. `least`: with fewer on the bill at that
 * price, they can be other goods, still to come, while these are on a line at a
 * new price. As many as came at that price; where every price on the bill is
 * one of the receipt's (the key has it then), as many as went back.
 */
async function cameAt(
  fyo: Fyo,
  o: Open,
  of: Open[]
): Promise<{
  price: number | null;
  least: number;
  /** All of the item on the goods receipt. */
  lines: { rate: number; units: number }[];
}> {
  const [item, batch, known] = o.key.split('\u0000');
  const linesOf = async (name: string) => {
    const doc = await fyo.doc.getDoc(PurchaseReceipt, name);
    return ((doc.items ?? []) as Row[])
      .filter((l) => goodsOf(l) === `${item}\u0000${batch}`)
      .map((l) => ({
        rate: (l.rate as unknown as Money).float,
        units: unitsOf(l),
      }));
  };
  const came = await linesOf(String(o.paper.returnAgainst));
  if (known !== undefined)
    return {
      price: Number(known),
      least: total(of.filter((x) => x.key === o.key)),
      lines: came,
    };
  const [back] = await linesOf(o.paper.name);
  // Its own goods return can have been given another price by hand.
  const isOne = new Set(came.map((l) => l.rate)).size === 1;
  const price = (isOne ? came[0] : back)?.rate ?? null;
  const least = total(came.filter((l) => l.rate === price));
  return { price, least, lines: came };
}

/** What each document left on `account`, without its sign. */
async function valuesOn(
  fyo: Fyo,
  account: string,
  papers: Paper[]
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!papers.length) return out;
  for (const x of (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'credit', 'referenceType', 'referenceName'],
    filters: {
      account,
      reverted: false,
      referenceType: ['in', [PurchaseInvoice, PurchaseReceipt]],
      referenceName: ['in', papers.map((p) => p.name)],
    },
  })) as Row[]) {
    // A note credits the account, and goods that go back debit it.
    const sign = x.referenceType === PurchaseInvoice ? -1 : 1;
    const name = String(x.referenceName);
    const net = Number(x.debit ?? 0) - Number(x.credit ?? 0);
    out.set(name, (out.get(name) ?? 0) + sign * net);
  }
  return out;
}

/** Where fewer are in stock than a note is for: those can't all go back. */
async function nameSince(fyo: Fyo, asked: { other: Back; of: Open[] }[]) {
  const took = await tookSince(
    fyo,
    asked.map((x) => x.other)
  );
  for (const { other, of } of asked) {
    const since = took(other.name, other.item);
    if (!since) continue;
    let most = 0;
    for (const o of of) {
      const [item, , price] = o.key.split('\u0000');
      if (item !== other.item) continue;
      const bill = String(o.paper.returnAgainst);
      // Goods in a batch with one price have none in their key: what the note
      // took off for each is what the bill put on it.
      const cost =
        price === undefined
          ? o.value / o.units
          : await billedCost(fyo, bill, item, Number(price));
      const units = Math.min(o.units, other.units);
      most = Math.max(most, units * Math.abs(cost - other.rate));
    }
    other.since = {
      ...since,
      ...(Number.isFinite(most)
        ? { most: fyo.pesa(most.toFixed(decimalsOf(fyo))) }
        : {}),
    };
  }
}

async function countLeft(fyo: Fyo, toDate: string, notes: WaitingNote[]) {
  const items = [...new Set(notes.flatMap((n) => n.goods.map((g) => g.item)))];
  const left = new Map<string, number>();
  const last = new Date(`${toDate}T12:00:00`).toISOString();
  for (const item of items) {
    const there = await fyo.db.getStockQuantity(
      item,
      undefined,
      undefined,
      last
    );
    left.set(item, near(there ?? 0));
  }
  for (const g of notes.flatMap((n) => n.goods)) {
    const there = Math.max(0, left.get(g.item) ?? 0);
    if (there < g.units) g.left = there;
  }
}
