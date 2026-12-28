/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/** Issue 404's specs: goods at two prices, some gone, some sent back. */
import type { Doc } from 'fyo/model/doc';
import { stockValueTie } from 'models/inventory/stockReads';
import { company, K } from './goodsBack364';
import { day } from './vatGoods287';
import { RETURNS_WORKED } from '../staleCause';

/** As an update of the file does: its time is after what was asked before. */
export async function updated(fyo: Any) {
  if (await fyo.db.exists('PatchRun', RETURNS_WORKED))
    await fyo.db.delete('PatchRun', RETURNS_WORKED);
  const at = new Date().toISOString();
  await fyo.db.insert('PatchRun', {
    name: RETURNS_WORKED,
    created: at,
    modified: at,
    createdBy: 'test',
    modifiedBy: 'test',
  });
}

export type Any = any;
export const [P, S, M] = ['PurchaseReceipt', 'Shipment', 'StockMovement'];

export async function shop(method: Any = 'MovingAverage', kind: Any = 'tt133') {
  const c = (await company(method, kind)) as Any;
  const { g } = c;
  const { fyo } = g;
  const settings = fyo.singles.InventorySettings;
  /** Units and value in stock of `item`, in thousands, and its rows of 0. */
  const stock = async (item: string, location?: string) => {
    const rows = (await fyo.db.getAllRaw('StockLedgerEntry', {
      fields: ['quantity', 'value', 'lots', 'referenceName'],
      filters: { item, ...(location ? { location } : {}) },
    })) as Any[];
    return {
      units: rows.reduce((a: number, r) => a + Number(r.quantity), 0),
      value:
        Math.round(rows.reduce((a: number, r) => a + Number(r.value), 0)) / K,
      rests: rows.filter((r) => String(r.lots).includes('"average"')),
    };
  };
  /** What a document put on each account, in thousands, debit positive. */
  const posted = async (name: string) => {
    const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit'],
      filters: { referenceName: name, reverted: false },
    })) as Any[];
    const out: Record<string, number> = {};
    for (const r of rows) {
      const k =
        r.account === settings.stockInHand
          ? 'stock'
          : r.account === settings.stockReceivedButNotBilled
          ? 'received'
          : r.account === settings.costOfGoodsSold
          ? 'cost'
          : String(r.account).split(' ')[0];
      out[k] = (out[k] ?? 0) + (Number(r.debit) - Number(r.credit)) / K;
    }
    for (const k of Object.keys(out)) if (!out[k]) delete out[k];
    return out;
  };
  /** Goods back to the supplier, posted. */
  const send = async (
    receipt: string,
    lines: [string, number, number?][],
    date = '2026-11-10',
    location = g.location
  ): Promise<Doc> => {
    const from: Any = await fyo.doc.getDoc(P, receipt);
    return await g.post(
      P,
      { party: 'NCC', date: day(date), returnAgainst: receipt },
      lines.map(([item, quantity, rate]) => ({
        item,
        location,
        quantity: -quantity,
        rate:
          rate === undefined
            ? from.items.find((l: Any) => l.item === item).rate
            : rate * K,
      }))
    );
  };
  /** The stock ledger agrees with the stock account. */
  const ties = async () =>
    (await stockValueTie(fyo, '2026-12-31')).difference.float;
  /** The words that refuse it; '' when nothing does. */
  const no = async (run: () => Promise<unknown>): Promise<string> => {
    try {
      await run();
      return '';
    } catch (e) {
      return (e as Error).message;
    }
  };
  return { ...c, fyo, stock, posted, send, ties, no };
}
