/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 348: what a posting reads when its receipt has debit notes already. By
 * counts, not by the clock: a receipt's documents are replayed as often after
 * twelve notes as after six, and each further note adds a few reads, not all
 * of the others' again. Before, the twentieth note took ten times as long.
 * Synthetic (shared rule 9).
 */
import test from 'tape';
import { replayRuns } from 'models/inventory/receiptBilling';
import { wrongAmounts } from 'models/inventory/wrongAmounts';
import { Any, closeAll } from './vatCompany287';
import { day, goods, METHODS } from './vatGoods287';

interface Work {
  replays: number;
  reads: number;
}

type All = Record<string, Work>;

/**
 * What each posting took after `count` notes of one bill for two items.
 * `isTwoLines` (issue 337): each item on two lines, the last without VAT.
 */
async function workAfter(
  method: typeof METHODS[number],
  count: number,
  isTwoLines = false
) {
  const g = (await goods(method, 'household')) as Any;
  const { fyo } = g;
  let reads = 0;
  const getAllRaw = fyo.db.getAllRaw.bind(fyo.db);
  fyo.db.getAllRaw = (...args: Any[]) => {
    reads++;
    return getAllRaw(...args);
  };
  const out: All = {};
  const counted = async (name: string, run: () => Promise<Any>) => {
    replayRuns.count = reads = 0;
    const result = await run();
    out[name] = { replays: replayRuns.count, reads };
    return result;
  };
  let n = 0;
  const next = () =>
    new Date(Date.UTC(2026, 7, ++n)).toISOString().slice(0, 10);
  const items = [await g.item(), await g.item()];
  const receipt = await g.receive(
    items.flatMap((item) =>
      (isTwoLines ? [20, 10] : [30]).map((quantity) => ({
        item,
        quantity,
        rate: 100000,
      }))
    ),
    next()
  );
  const bill = (quantity: number, without = 0) =>
    g.post(
      'PurchaseInvoice',
      {
        party: 'NCC',
        date: day(next()),
        account: g.acc('331'),
        backReference: receipt.name,
      },
      items.flatMap((item) => {
        const line = { item, account: g.acc('3389'), rate: 100000 };
        const its = [{ ...line, quantity, tax: 'VAT-10-IN' }];
        return without ? [...its, { ...line, quantity: without }] : its;
      })
    );
  const first = await (isTwoLines ? bill(20, 5) : bill(25));
  let sale: Any;
  // Three of each are left: the later notes are for goods sold.
  for (const item of items) sale = await g.ship(item, next(), 27);
  let note: Any;
  for (let k = 1; k <= count; k++) {
    note = await first.getReturnDoc();
    await note.set('date', day(next()));
    await note.set('returnReason', 'Trả lại hàng');
    for (const l of [...note.items])
      if (l.tax) await l.set('quantity', -1);
      else await note.remove('items', note.items.indexOf(l));
    await note.sync();
    await counted('debit note', () => note.submit());
  }
  await counted('its cancel', () => note.cancel());
  await counted('goods return', () => g.sendBack(receipt, items[0], next(), 2));
  await counted('customer return', () =>
    g.post(
      'Shipment',
      { party: 'KH', date: day(next()), returnAgainst: sale.name },
      [{ item: items[1], location: g.location, quantity: -1, rate: 150000 }]
    )
  );
  await counted('further bill', () => bill(3));
  await counted('Month end', () => wrongAmounts(fyo));
  return out;
}

/** At most: replays, and reads that one more note adds. */
const MOST: Record<string, [number, number]> = {
  'debit note': [2, 90],
  'its cancel': [2, 135],
  'goods return': [15, 320],
  'customer return': [5, 320],
  'further bill': [12, 740],
  'Month end': [4, 345],
};

/** The same goods on two lines, first in, first out: the lines are compared. */
const MOST_BY_LINE: typeof MOST = {
  ...MOST,
  'debit note': [3, 220],
  'goods return': [15, 480],
};

const compare = (t: test.Test, six: All, twelve: All, most: typeof MOST) => {
  for (const [name, [replays, reads]] of Object.entries(most)) {
    const [a, b] = [six[name], twelve[name]];
    t.equal(b.replays, a.replays, `${name}: as many replays`);
    t.ok(b.replays <= replays, `${name}: ${b.replays} replays`);
    const more = (b.reads - a.reads) / 6;
    t.ok(more <= reads, `${name}: ${more} more reads a note`);
  }
};

for (const method of METHODS)
  test(`${method}: a posting's work after six and after twelve debit notes`, async (t) => {
    const six = await workAfter(method, 6);
    compare(t, six, await workAfter(method, 12), MOST);
  });

for (const method of METHODS)
  test(`${method}: the same, each of the goods on two lines`, async (t) => {
    const six = await workAfter(method, 6, true);
    const twelve = await workAfter(method, 12, true);
    compare(t, six, twelve, method === 'FIFO' ? MOST_BY_LINE : MOST);
  });

test('close', closeAll);
