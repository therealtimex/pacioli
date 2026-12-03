/**
 * Pacioli (#54, verifier-2 r40 note 1, lead core-task r65): the as-at-date
 * stock tie (tests/stockTie.ts) reads a stock document's date as the
 * local calendar date, as the ledger does, not as the stored UTC text.
 *
 * A stock document's `date` is a Datetime, stored in UTC. A receipt near
 * local midnight is stored on another UTC day:
 * - west of UTC (e.g. America/Los_Angeles): 23:30 local on the tie date is
 *   stored as the next day;
 * - east of UTC (e.g. Asia/Ho_Chi_Minh): 00:30 local on the day after is
 *   stored as the tie date.
 * Either way the tie as at that date must count the receipt as its local
 * date says, as `stockValueTie` and the ledger do. Run under UTC the two
 * days are the same and the check holds trivially (no such receipt).
 *
 * Synthetic company, item and figures (rule 9).
 */
import { ModelNameEnum } from 'models/types';
import { stockValueTie } from 'models/inventory/stockReads';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { stockTieAsAt } from 'tests/stockTie';
import { getItem, getStockTransfer } from './helpers';

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

const item = 'Midnight Pen';
const location = 'Stores';
const party = 'Midnight Supplier';
const TIE = '2026-03-30';
const AFTER = '2026-03-31';

/** Local wall-clock time on a calendar date. */
const local = (day: string, h: number, m: number) => {
  const [y, mo, d] = day.split('-').map(Number);
  return new Date(y, mo - 1, d, h, m, 0, 0);
};

test('a receipt near local midnight: the tie as at its date counts it by its local date', async (t) => {
  await fyo.doc.getNewDoc('Item', getItem(item, 100)).sync();
  if (!(await fyo.db.exists('Location', location))) {
    await fyo.doc.getNewDoc('Location', { name: location }).sync();
  }
  await fyo.doc.getNewDoc('Party', { name: party, role: 'Both' }).sync();

  const receipt = async (when: Date, quantity: number) => {
    const doc = await getStockTransfer(
      ModelNameEnum.PurchaseReceipt,
      party,
      when,
      [{ item, location, quantity, rate: 100 }],
      fyo
    );
    await doc.sync();
    await doc.submit();
    return doc.name!;
  };
  await receipt(local('2026-03-20', 12, 0), 10);

  // West of UTC: 23:30 on the tie date, stored as the next UTC day. East:
  // 00:30 the day after, stored as the tie date's UTC day.
  const west = local(TIE, 12, 0).getTimezoneOffset() > 0;
  const near = west ? local(TIE, 23, 30) : local(AFTER, 0, 30);
  const nearName = await receipt(near, 5);
  const stored = (
    (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
      fields: ['date'],
      filters: { referenceName: nearName },
    })) as { date: string }[]
  )[0]?.date;
  t.comment(
    `TZ ${String(
      process.env.TZ
    )}: the near-midnight receipt at ${near.toString()}, stored ${String(
      stored
    )}`
  );

  // As at the tie date: west, both receipts (15 × 100); east, the first only.
  const expected = west ? '1500.00' : '1000.00';
  const raw = await stockTieAsAt(fyo, TIE);
  const tie = await stockValueTie(fyo, TIE);
  t.deepEqual(
    [
      raw.stock.round(2),
      raw.ledger.round(2),
      tie.stockValue.round(2),
      tie.ledger.round(2),
    ],
    [expected, expected, expected, expected],
    `as at ${TIE}: the raw tie, stock and ledger, and stockValueTie all ${expected}`
  );
  const next = await stockTieAsAt(fyo, AFTER);
  t.deepEqual(
    [next.stock.round(2), next.ledger.round(2)],
    ['1500.00', '1500.00'],
    `as at ${AFTER}: both receipts`
  );
});

closeTestFyo(fyo, __filename);
