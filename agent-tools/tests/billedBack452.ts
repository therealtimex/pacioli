/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 452: the company of its specs: a goods receipt with several prices,
 * goods that go back, a bill for all, debit notes, and Month end. With the
 * posting gate. Synthetic (shared rule 9).
 */
import type test from 'tape';
import { decideApproval } from '../approvals';
import { approvalsPostingGate } from '../postingGate';
import { P } from './goodsBack364';
import type { Any } from './goodsBack364';
import { TOKEN } from './vatCompany287';
import { day, goods, METHODS, VAT } from './vatGoods287';

export const PI = 'PurchaseInvoice';
export const CODE = 'OTHER_GOODS_BACK_BILLED';
export const human = {
  ...{ approverId: 'Chủ', approverKind: 'human' as const },
  ...{ reason: 'thử', decision: 'approve' as const },
};
export type Kind = 'household' | 'tt133';
export type Prices = number[];

/** Four of each line, at `prices`; the bill is for `billed` of them. */
export async function start(
  method: typeof METHODS[number],
  kind: Kind,
  {
    prices = [100000, 120000] as Prices,
    billed = [4, 4],
    /** The bill and its debit notes in dollars, at this rate. */
    dollars = 0,
  } = {}
) {
  let isOn = false;
  const g = (await goods(method, kind, {
    ...approvalsPostingGate,
    check: (r: Any, f: Any) =>
      isOn
        ? approvalsPostingGate.check(r, f)
        : Promise.resolve({ allow: true, ref: 'setup' }),
  } as Any)) as Any;
  const item = await g.item();
  const party = dollars ? 'Abroad' : 'NCC';
  if (dollars)
    await g.fyo.doc
      .getNewDoc('Party', {
        ...{ name: party, role: 'Supplier', currency: 'USD' },
        defaultAccount: g.acc('331'),
      })
      .sync();
  const { name: receipt } = dollars
    ? await g.post(
        P,
        { party, date: day('2026-11-01') },
        prices.map((rate) => ({
          item,
          quantity: 4,
          rate,
          location: g.location,
        }))
      )
    : await g.receive(
        prices.map((rate) => ({ item, quantity: 4, rate })),
        '2026-11-01'
      );
  const { items } = await g.fyo.doc.getDoc(P, receipt);
  /** Set up without the gate. */
  const plainly = async <T>(fn: () => Promise<T>) => {
    isOn = false;
    try {
      return await fn();
    } finally {
      isOn = true;
    }
  };
  const back = (line: number, quantity = 1, date = '2026-11-02') =>
    plainly(async () => {
      const { name } = await g.post(
        P,
        { party, date: day(date), returnAgainst: receipt },
        [
          {
            ...{ item, quantity: -quantity, location: items[0].location },
            rate: prices[line - 1],
          },
        ]
      );
      return String(name);
    });
  let invoice = '';
  const bill = () =>
    plainly(async () => {
      const { name } = await g.post(
        PI,
        {
          ...{ party, date: day('2026-11-03') },
          ...(dollars ? { currency: 'USD', exchangeRate: dollars } : {}),
          ...{ account: g.acc('331'), backReference: receipt },
        },
        billed
          .map((quantity, i) => ({
            quantity,
            rate: dollars ? g.fyo.pesa(prices[i] / dollars) : prices[i],
          }))
          .filter((l) => l.quantity)
          .map((l) => ({ item, account: g.acc('3389'), tax: VAT, ...l }))
      );
      invoice = String(name);
    });
  const note = async (line: number, quantity = 1, date = '2026-11-10') => {
    const d = await g.write('create_draft_credit_note', {
      ...{ invoiceType: PI, invoice, date, returnReason: 'trả lại' },
      lines: [{ item, line, quantity }],
    });
    return { name: String(d.name), warnings: (d.warnings ?? []) as Any[] };
  };
  /** Asks for the approval; its page. */
  const page = async (name: string) => {
    const { approval } = await g.write('request_approval', {
      ...{ schemaName: PI, name },
    });
    const its = await g.read('get_approval', { id: approval.id });
    return { id: String(approval.id), goodsBack: its.goodsBack };
  };
  const post = async (name: string, id: string) => {
    await decideApproval(g.fyo, id, human, TOKEN);
    await g.write('submit_document', { schemaName: PI, name });
  };
  const forNote = (name: string) =>
    g.write('draft_stock_return_for_note', {
      ...{ invoiceType: PI, note: name, date: '2026-11-12' },
    });
  /** Its goods go back, by the goods return that Pacioli drafts. */
  const returned = async (name: string) => {
    const { drafts } = await forNote(name);
    await plainly(async () => {
      const doc = await g.fyo.doc.getDoc(P, drafts[0].name);
      await doc.submit();
    });
    return String(drafts[0].name);
  };
  /** What Month end asks for these days. */
  const end = async (fromDate: string, toDate: string) =>
    (await g.read('get_period_close_check', { fromDate, toDate }))
      .matchedAtOtherPrice?.documents as Any[] | undefined;
  /** Goods; goods received, not yet invoiced; cost of goods sold. */
  const books = async () => {
    const b = await g.balances('1561', '3389', '632');
    return ['1561', '3389', '632'].map((a) => Math.round(Number(b[a] ?? 0)));
  };
  return {
    ...{
      g,
      back,
      bill,
      note,
      page,
      post,
      forNote,
      returned,
      end,
      books,
      plainly,
      item,
    },
  };
}
export const askedOf = (warnings: Any[]) =>
  warnings.filter((w) => w.code === CODE);

export const KINDS: Kind[] = ['household', 'tt133'];

/**
 * As in the right order. Where goods were sold before the goods return, first
 * in, first out can leave the difference on those: right with what they cost.
 */
export const sameEnd = (
  t: test.Test,
  [goods1, open1, cost1]: number[],
  [goods2, open2, cost2]: number[],
  isSold: boolean,
  what: string
) => {
  t.deepEqual(
    isSold ? [goods1 + cost1, open1] : [goods1, open1, cost1],
    isSold ? [goods2 + cost2, open2] : [goods2, open2, cost2],
    `${what}: as in the right order`
  );
};
