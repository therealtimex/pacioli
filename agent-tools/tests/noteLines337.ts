/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 337, for its specs: a household's receipt with the same goods on
 * several lines, first in, first out, and what happens to them. Synthetic
 * (shared rule 9).
 */
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { wrongAmounts } from 'models/inventory/wrongAmounts';
import type { Any } from './vatCompany287';
import { day, goods, METHODS } from './vatGoods287';

export const FIFO = METHODS.find((m) => m === 'FIFO')!;
export interface Line {
  quantity: number;
  rate: number;
  vat?: 8 | 10;
  location?: string;
}
const ACCOUNTS = ['632', '6422', '1561', '3389'];
export const sum = (list: number[]) => list.reduce((a, n) => a + n, 0);

/** `isSerial`: each unit has a serial number, and they leave in order. */
export const start = async (lines: Line[], isSerial = false) => {
  const g = (await goods(FIFO, 'household')) as Any;
  const a = isSerial ? 'Máy' : ((await g.item()) as string);
  if (isSerial) {
    const { fyo } = g;
    await fyo.singles.InventorySettings.setAndSync('enableSerialNumber', true);
    const item = { name: a, rate: 100000, for: 'Both', trackItem: true };
    const account = { incomeAccount: g.acc('5111') };
    await fyo.doc
      .getNewDoc('Item', { ...item, ...account, hasSerialNumber: true })
      .sync();
  }
  const serials = (from: number, units: number) =>
    isSerial
      ? {
          serialNumber: Array.from(
            { length: units },
            (_, i) => `S${from + i}`
          ).join('\n'),
        }
      : {};
  let came = 0;
  let left = 0;
  let n = 0;
  const next = () => `2026-12-${String(++n).padStart(2, '0')}`;
  const r = (await g.receive(
    lines.map(({ quantity, rate, location }) => ({
      item: a,
      quantity,
      rate,
      ...(location ? { location } : {}),
      ...serials((came += quantity) - quantity, quantity),
    })),
    next()
  )) as Doc;
  const bill = (billed: Line[] = lines) =>
    g.post(
      'PurchaseInvoice',
      {
        party: 'NCC',
        date: day(next()),
        account: g.acc('331'),
        backReference: r.name,
      },
      billed.map((l) => ({
        item: a,
        account: g.acc('3389'),
        rate: l.rate,
        quantity: l.quantity,
        ...(l.vat ? { tax: `VAT-${l.vat}-IN` } : {}),
      }))
    ) as Promise<Doc>;
  const now = async () => {
    const b = await g.balances(...ACCOUNTS);
    return ACCOUNTS.map((k) => Math.round((b[k] ?? 0) as number));
  };
  const back = (sale: Doc, quantity: number) =>
    g.post(
      'Shipment',
      { party: 'KH', date: day(next()), returnAgainst: sale.name },
      [{ item: a, location: g.location, quantity: -quantity, rate: 150000 }]
    );
  /** A debit note for these units of each line. */
  const credit = async (of: Doc, units: number[], date = next()) => {
    const note = (await (of as Invoice).getReturnDoc()) as Any;
    await note.set('date', day(date));
    await note.set('returnReason', 'Trả lại hàng');
    // A line that is credited already isn't on a new note.
    const its = ((of as Any).items as Any[]).map((l) =>
      note.items.find(
        (x: Any) => x.tax === l.tax && x.rate.float === l.rate.float
      )
    );
    for (const [i, l] of its.entries())
      if (units[i]) await l.set('quantity', -units[i]);
      else if (l) await note.remove('items', note.items.indexOf(l));
    await note.sync();
    await note.submit();
    return note as Doc;
  };
  // Issue 368: 3389 is right and the rest can't be told: no amount is named.
  const named = async (toDate?: string) =>
    (await wrongAmounts(g.fyo, toDate)).map(
      (w) =>
        w.cant ??
        (w.isUnchecked && !w.open.length ? 'open is right' : 'amounts')
    );
  /** `units` made into one of other goods, worth `rate`. */
  const make = async (units: number, rate: number) => {
    const other = (await g.item()) as string;
    await g.post(
      'StockMovement',
      { movementType: 'Manufacture', date: day(next()) },
      [
        { item: a, fromLocation: g.location, quantity: units, rate: 100000 },
        { item: other, toLocation: g.location, quantity: 1, rate },
      ]
    );
    return other;
  };
  const ship = (units: number, at = g.location) =>
    (isSerial
      ? g.post('Shipment', { party: 'KH', date: day(next()) }, [
          {
            item: a,
            location: at,
            quantity: units,
            rate: 150000,
            ...serials((left += units) - units, units),
          },
        ])
      : g.ship(a, next(), units, at)) as Promise<Doc>;
  const use = (units: number) => g.issue(a, next(), units);
  const send = (units: number) =>
    isSerial
      ? g.post(
          'PurchaseReceipt',
          { party: 'NCC', date: day(next()), returnAgainst: r.name },
          [
            {
              item: a,
              location: g.location,
              quantity: -units,
              rate: 100000,
              ...serials((left += units) - units, units),
            },
          ]
        )
      : g.sendBack(r, a, next(), units);
  const move = (units: number) => g.move(a, next(), units);
  return {
    g,
    a,
    receipt: r,
    bill,
    now,
    back,
    credit,
    named,
    ship,
    use,
    send,
    move,
    make,
  };
};

export const line = (quantity: number, vat?: 8 | 10, rate = 100000): Line => ({
  quantity,
  rate,
  ...(vat ? { vat } : {}),
});
export type Start = Awaited<ReturnType<typeof start>>;
