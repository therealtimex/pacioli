/**
 * Issue 281 (verdicts v7 to v10): when a cancel is refused and names documents
 * to cancel first, doing exactly that has to work, to the end. Random stock
 * histories at mixed prices, each with invoiced sales that stay: every
 * document's cancel is tried, and every way out a refusal names is carried
 * out: each step in its order, then the document itself. Where a refusal says
 * that no steps were found (`none`), cancelling the open documents that are
 * short must not help (`inTheWay`: the short one is itself named as one that
 * stays). `hidden`: there are some all the same, through other documents. The
 * words claim no more than that none were found.
 *
 * 236 to 405 are ones in which steps were named that didn't work; 23, 32 and
 * 39 found none where the short one was a way (verdict v9), and 11, 307 and 717
 * said so without having looked. FROM and SEEDS ask
 * others; SAME=1 with about three documents a day; EMPTY=1 with about half of
 * what goes out taking all that is there (verdict v11). All names and figures are made up
 * (shared rule 9).
 */
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { draftInvoiceFromStockTransfer } from '../stockLinks';
import {
  LaterDocumentsError,
  NO_STEPS,
  TooFewGoodsError,
  TooFewLeftError,
} from '../stockWorth';
import { MovementTypeEnum, ValuationMethod } from '../types';
import { getItem, getStockMovement, getStockTransfer } from './helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const { FROM, SEEDS, SAME, EMPTY } = process.env;
const HISTORIES = SEEDS
  ? [...Array(Number(SEEDS)).keys()].map((i) => i + Number(FROM ?? 1))
  : [
      1, 2, 3, 4, 5, 6, 7, 8, 236, 240, 259, 297, 335, 405, 23, 32, 39, 11, 307,
      717,
    ];
/** Those with about three documents a day. */
const SAME_DAY = [2, 45, 106, 330];
/** Those in which about half of what goes out takes all that is there. */
const EMPTIED = [1, 2, 3, 4, 5, 6];
const PLACES = ['Bay A', 'Bay B'];
const PARTY = 'Corvale Parts';
const day = (n: number) => new Date(2026, 2, n, 12);
const { MaterialReceipt, MaterialTransfer, Manufacture } = MovementTypeEnum;
const { PurchaseReceipt, Shipment } = ModelNameEnum;

interface Op {
  kind: 'receive' | 'enter' | 'ship' | 'bill' | 'shipMade' | 'move' | 'make';
  on: number;
  at: string;
  quantity: number;
  rate: number;
  /** Takes all that is there, whatever `quantity` says. */
  all?: boolean;
}

/** Numbers from 0 to 1, the same ones for the same seed. */
function numbers(seed: number) {
  let s = (seed * 2654435761) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let x = Math.imul(s ^ (s >>> 15), 1 | s);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * `same`: about three documents a day, in the order they are posted. `empty`:
 * about half of what goes out takes all that is there, so that a place is
 * emptied and filled again.
 */
function history(seed: number, same: boolean, empty: boolean): Op[] {
  const next = numbers(seed);
  const int = (a: number, b: number) => a + Math.floor(next() * (b - a + 1));
  const pick = <T>(l: T[]) => l[int(0, l.length - 1)];
  const n = int(8, 12);
  const days = [...Array(n).keys()].map((i) => i + 1);
  // Every other history is posted in another order than it is dated.
  if (seed % 2)
    for (let i = 0; i < 3; i++) {
      const [a, b] = [int(3, n - 1), int(3, n - 1)];
      [days[a], days[b]] = [days[b], days[a]];
    }
  if (same) for (const [i, on] of days.entries()) days[i] = Math.ceil(on / 3);
  // First two receipts and an invoiced sale, that can't be cancelled again.
  return days.map((on, i) => {
    const kind: Op['kind'] =
      i < 2
        ? pick(['receive', 'enter'])
        : i === 2
        ? 'bill'
        : pick([
            'receive',
            'receive',
            'enter',
            'ship',
            'ship',
            'ship',
            'bill',
            'shipMade',
            'move',
            'move',
            'make',
          ]);
    const op: Op = {
      kind,
      on,
      at: i < 3 ? PLACES[0] : pick([PLACES[0], PLACES[0], PLACES[1]]),
      quantity: i < 2 ? int(20, 60) : i === 2 ? int(5, 30) : int(1, 50),
      // Dear and cheap ones, so that value runs short before quantity does.
      rate: pick([1, 5, 25]) + int(0, 99) / 100,
    };
    if (empty && i > 2 && !['receive', 'enter'].includes(kind))
      op.all = next() < 0.5;
    return op;
  });
}

for (const method of [ValuationMethod.FIFO, ValuationMethod.MovingAverage]) {
  const fyo = getTestFyo();
  setupTestFyo(fyo, `${__filename} ${method}`);

  const post = async (doc: Any) => {
    await doc.sync();
    await doc.submit();
    return doc;
  };
  /** Invoiced shipments: the tools refuse their cancel, the core doesn't. */
  const invoiced = new Set<string>();
  const cancel = async (schemaName: string, name: string) => {
    if (invoiced.has(name)) throw new Error(`${name} was invoiced`);
    const doc = (await fyo.doc.getDoc(schemaName, name, {
      skipDocumentCache: true,
    })) as Any;
    await doc.cancel();
  };
  /** Cancels it: null, or why not. */
  const goes = (schemaName: string, name: string): Promise<Error | null> =>
    cancel(schemaName, name).then(
      () => null,
      (e: Error) => e
    );
  /** What the stock manager says of its cancel, as things are. */
  const tooFew = async (doc: Any): Promise<Error | null> =>
    (
      (await fyo.doc.getDoc(doc.schemaName, doc.name, {
        skipDocumentCache: true,
      })) as Any
    )
      .assertEnoughLeft()
      .then(
        () => null,
        (e: Error) => e
      );
  /** What is there of `item` at the end of `op`'s day. */
  const thereOn = async (item: string, op: Op): Promise<number> => {
    const rows = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
      fields: ['quantity', 'date'],
      filters: { item, location: op.at },
    })) as { quantity: number; date: string }[];
    return rows
      .filter((r) => new Date(r.date) <= day(op.on))
      .reduce((a, r) => a + Number(r.quantity), 0);
  };
  const make = async (item: string, op: Op) => {
    if (op.all) {
      const of = op.kind === 'shipMade' ? `${item} made` : item;
      op.quantity = (await thereOn(of, op)) || op.quantity;
    }
    const { kind, at, quantity, rate } = op;
    const date = day(op.on);
    const other = PLACES.find((p) => p !== at);
    const line = { item, quantity, rate };
    const made = `${item} made`;
    if (kind === 'enter')
      return post(
        await getStockMovement(
          MaterialReceipt,
          date,
          [{ ...line, to: at }],
          fyo
        )
      );
    if (kind === 'move')
      return post(
        await getStockMovement(
          MaterialTransfer,
          date,
          [{ ...line, from: at, to: other }],
          fyo
        )
      );
    if (kind === 'make')
      return post(
        await getStockMovement(
          Manufacture,
          date,
          [
            { ...line, from: at },
            { ...line, item: made, to: at },
          ],
          fyo
        )
      );
    const doc = await post(
      await getStockTransfer(
        kind === 'receive' ? PurchaseReceipt : Shipment,
        PARTY,
        date,
        [
          {
            ...line,
            item: kind === 'shipMade' ? made : item,
            location: at,
          },
        ],
        fyo
      )
    );
    if (kind === 'bill') {
      const { name } = await draftInvoiceFromStockTransfer(fyo, {
        transferType: 'Shipment',
        transfer: doc.name as string,
      });
      await ((await fyo.doc.getDoc('SalesInvoice', name)) as Any).submit();
      invoiced.add(doc.name as string);
    }
    return doc;
  };

  test(`${method}: setup`, async (t) => {
    const settings = (await fyo.doc.getDoc('InventorySettings')) as Any;
    await settings.setAndSync('valuationMethod', method);
    for (const name of PLACES)
      await fyo.doc.getNewDoc('Location', { name }).sync();
    await fyo.doc
      .getNewDoc('Party', {
        name: PARTY,
        role: 'Both',
        defaultAccount: 'Debtors',
      })
      .sync();
    t.end();
  });

  test(`${method}: every way out that a refusal names works`, async (t) => {
    const count = {
      done: 0,
      steps: 0,
      kept: 0,
      worth: 0,
      refused: 0,
      tried: 0,
      none: 0,
      other: 0,
      hidden: 0,
      inTheWay: 0,
      free: 0,
    };
    for (const [seed, same, empty] of [
      ...HISTORIES.map((h) => [h, SAME === '1', EMPTY === '1'] as const),
      ...(SEEDS ? [] : SAME_DAY.map((h) => [h, true, false] as const)),
      ...(SEEDS ? [] : EMPTIED.map((h) => [h, h % 2 === 0, true] as const)),
    ]) {
      const kind = `${same ? ' same day' : ''}${empty ? ' emptied' : ''}`;
      // Each document's cancel is asked of the same history made anew.
      for (const asked of history(seed, same, empty).keys()) {
        const ops = history(seed, same, empty);
        const item = `Item ${seed}-${asked}${kind}`;
        for (const name of [item, `${item} made`])
          await fyo.doc.getNewDoc('Item', getItem(name, 10)).sync();
        const docs: Any[] = [];
        for (const op of ops) {
          // What the stock doesn't allow isn't part of the history.
          docs.push(await make(item, op).catch(() => null));
        }
        const doc = docs[asked];
        if (!docs[2]) t.fail(`seed ${seed}: no invoiced sale`);
        if (!doc || ops[asked].kind === 'bill') continue;
        const said = await goes(doc.schemaName, doc.name);
        if (!said) {
          count.free++;
          continue;
        }
        const text = `seed ${seed}${kind}, document ${asked} of ${JSON.stringify(
          ops.map((o, i) => (docs[i] ? { ...o, name: docs[i].name } : null))
        )}`;
        if (!(said instanceof LaterDocumentsError)) {
          count.refused++;
          if (/leave this document/i.test(said.message))
            t.fail(`says to leave it: ${said.message}; ${text}`);
          if (!said.message.endsWith(NO_STEPS)) {
            // Stock below 0 before: it says what to put right.
            if (!said.message.includes('First put that right')) count.other++;
            continue;
          }
          // No open document that is short of goods may have been a way out.
          let gone = 0;
          for (;;) {
            const e = await tooFew(doc);
            const later = e instanceof TooFewGoodsError ? e.later : undefined;
            if (!later) break;
            const { referenceType, referenceName } = later;
            // Named as one that stays (its goods went on into an invoice).
            const stays =
              said instanceof TooFewLeftError &&
              said.keeps.some((k) => k.referenceName === referenceName);
            if (stays && !invoiced.has(referenceName)) count.inTheWay++;
            if (stays || (await goes(referenceType, referenceName))) break;
            gone++;
          }
          if (gone) {
            count.tried++;
            if (!(await goes(doc.schemaName, doc.name))) {
              t.fail(`${gone} short ones first: ${said.message}; ${text}`);
              continue;
            }
          }
          // All others that can go, go: is there a way that wasn't found?
          let left = docs.filter((d) => d && d !== doc);
          for (let before = -1; before !== left.length; ) {
            before = left.length;
            const still: Any[] = [];
            for (const d of [...left].reverse())
              if (await goes(d.schemaName, d.name)) still.unshift(d);
            left = still;
          }
          count.none++;
          if (!(await goes(doc.schemaName, doc.name))) count.hidden++;
          continue;
        }
        const steps = [
          ...said.cancelFirst.map((d) => [d.referenceType, d.referenceName]),
          [doc.schemaName, doc.name],
        ];
        let e: Error | null = null;
        for (const [schemaName, name] of steps) {
          e = await goes(schemaName, name);
          if (!e) continue;
          t.fail(`${name} of ${said.message}: ${e.message}; ${text}`);
          break;
        }
        if (e) continue;
        count.done++;
        count.steps += said.cancelFirst.length;
        if (said.keeps.length) count.kept++;
        if (said.reason === 'STOCK_WORTH_BELOW_ZERO') count.worth++;
      }
    }
    t.comment(`${method}: ${JSON.stringify(count)}`);
    t.ok(count.done >= 10, `${count.done} ways out carried out`);
    t.ok(count.kept > 0, `${count.kept} with a document that stays`);
    t.ok(count.worth > 0, `${count.worth} of issue 208's refusal`);
    t.ok(count.refused > 0, `${count.refused} refused with no step named`);
    t.end();
  });

  closeTestFyo(fyo, `${__filename} ${method}`);
}
