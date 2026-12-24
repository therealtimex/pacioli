/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 355, for its specs: a receipt with the same goods at several prices,
 * bills for some of them, returns, debit notes and sales. `right` works out
 * from the units alone what has to be in the books after each. Synthetic
 * (shared rule 9). Prices in thousands.
 */
import type { Doc } from 'fyo/model/doc';
import { withReturnReason } from 'tests/helpers';
import { Any } from './vatCompany287';
import { goods } from './vatGoods287';

export const METHODS = ['FIFO', 'MovingAverage'] as const;
export type Method = typeof METHODS[number];
/** Units, price without VAT, and the VAT rate (10). */
export type Line = [number, number, number?];
export type Step =
  | ['bill', Line[]]
  | ['send', Line[]]
  /** Of the nth bill, units at each price. */
  | ['note', number, Line[]]
  | ['sell', number]
  | ['cancel', number];

const at = (price: number) => Math.round(price * 1e6) / 1000;

/** Stock and cost together, and 3389, by the units of each price. */
export class Right {
  private readonly of = new Map<number, Record<string, number>>();
  private readonly bills: Line[][] = [];

  constructor(came: Line[]) {
    for (const l of came) this.add('came', l);
  }

  private add(what: string, [units, price, rate = 10]: Line, sign = 1) {
    const its = this.of.get(price) ?? { came: 0, billed: 0, back: 0, rate: 10 };
    its[what] += sign * units;
    if (what === 'billed') its.rate = rate;
    this.of.set(price, its);
  }

  step(s: Step) {
    if (s[0] === 'bill') {
      for (const l of s[1]) this.add('billed', l);
      this.bills.push(s[1]);
    }
    if (s[0] === 'send') for (const l of s[1]) this.add('back', l);
    if (s[0] === 'note') for (const l of s[2]) this.add('billed', l, -1);
    if (s[0] === 'cancel')
      for (const l of this.bills[s[1]]) this.add('billed', l, -1);
  }

  now(): [number, number] {
    let [goods, open] = [0, 0];
    for (const [price, u] of this.of) {
      const [vat, kept] = [(price * u.rate) / 100, u.came - u.back];
      goods += price * kept + vat * Math.min(u.billed, kept);
      open += price * (u.billed - kept) + vat * Math.max(0, u.billed - kept);
    }
    return [goods, open].map((n) => Math.round(n * 1000) / 1000) as [
      number,
      number
    ];
  }
}

export async function delivery(
  method: Method,
  came: Line[],
  kind: 'household' | 'tt133' = 'household'
) {
  const g = (await goods(method, kind)) as Any;
  const item = (await g.item()) as string;
  let n = 0;
  const date = () =>
    new Date(`2026-12-${String(++n).padStart(2, '0')}T00:00:00`);
  const its = { item, location: g.location };
  const receipt = (await g.post(
    'PurchaseReceipt',
    { party: 'NCC', date: date() },
    came.map(([quantity, p]) => ({ ...its, quantity, rate: at(p) }))
  )) as Doc;
  const bills: Any[] = [];
  const lineOf = ([quantity, p, rate = 10]: Line) => ({
    item,
    account: g.acc('3389'),
    quantity,
    rate: at(p),
    ...(p && rate ? { tax: `VAT-${rate}-IN` } : {}),
  });
  const bill = (lines: Line[], more: object[] = [], head: object = {}) =>
    g.post(
      'PurchaseInvoice',
      {
        party: 'NCC',
        date: date(),
        account: g.acc('331'),
        backReference: receipt.name,
        ...head,
      },
      [...lines.map(lineOf), ...more]
    ) as Promise<Any>;
  const run = async (s: Step) => {
    if (s[0] === 'bill') bills.push(await bill(s[1]));
    if (s[0] === 'send')
      await g.post(
        'PurchaseReceipt',
        { party: 'NCC', date: date(), returnAgainst: receipt.name },
        s[1].map(([quantity, p]) => ({
          ...its,
          quantity: -quantity,
          rate: at(p),
        }))
      );
    if (s[0] === 'note') {
      const note = withReturnReason(await bills[s[1]].getReturnDoc());
      await note.set('date', date());
      const left = s[2].map((l) => [...l]);
      for (const l of [...note.items]) {
        const of = left.find((x) => x[0] && at(x[1]!) === l.rate.float);
        const units = Math.min(of?.[0] ?? 0, -l.quantity);
        if (of) of[0]! -= units;
        if (units) await l.set('quantity', -units);
        else await note.remove('items', note.items.indexOf(l));
      }
      await note.sync();
      await note.submit();
    }
    if (s[0] === 'sell')
      await g.post('Shipment', { party: 'KH', date: date() }, [
        { ...its, quantity: s[1], rate: 200000 },
      ]);
    if (s[0] === 'cancel') await bills[s[1]].cancel();
  };
  /** 1561, 632 and 3389, in thousands. */
  const now = async (): Promise<[number, number, number]> => {
    const b = await g.balances('1561', '632', '3389');
    return ['1561', '632', '3389'].map(
      (k) => Math.round(Number(b[k] ?? 0)) / 1000
    ) as [number, number, number];
  };
  return { g, fyo: g.fyo, item, receipt, bills, bill, run, now, date };
}
