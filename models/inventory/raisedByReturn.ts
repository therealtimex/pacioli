/**
 * Issue 369: goods returns to a supplier that the ledger has the wrong way
 * round. At average cost, with a supplier's discount and goods for free on a
 * receipt billed in parts, version 0.4.54 could take more of the discount off
 * the goods than they had, so that the stock ledger rose while stock in hand
 * went down by the same amount. Nothing posts so any more. What is posted
 * stays, and this names it for Month end, by receipt, with the one entry that
 * brings stock in hand to the stock ledger. Read-only.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { storedCalendarDate } from 'utils/dates';
import { receivedNotBilledAccount } from './receiptDiscount';
import { decimalsOf } from './valuation';
import { entriesOnOpenGoods, namesDocument } from './wrongAmountsCorrected';

export interface RaisedByReturn {
  receipt: string;
  party: string;
  items: string[];
  /** The goods returns that are the wrong way round. */
  returns: string[];
  /** How much stock in hand is below the stock ledger for them. */
  amount: Money;
  /** The entry: more than 0 is a debit. */
  entry: { account: string; amount: Money }[];
  /** An entry with one of its numbers is posted already. */
  hasEntry: boolean;
}

type Row = Record<string, string | number | null>;

export async function raisedByReturn(
  fyo: Fyo,
  toDate: string
): Promise<RaisedByReturn[]> {
  const { PurchaseReceipt, PurchaseInvoice } = ModelNameEnum;
  const open = receivedNotBilledAccount(fyo);
  const cost = fyo.singles.InventorySettings?.costOfGoodsSold;
  if (!open || !cost) return [];
  const sent = (
    (await fyo.db.getAllRaw(PurchaseReceipt, {
      fields: ['name', 'date', 'party', 'returnAgainst'],
      filters: {
        submitted: true,
        cancelled: false,
        returnAgainst: ['!=', ''],
      } as Record<string, unknown> as Record<string, boolean>,
    })) as Row[]
  ).filter(
    (r) =>
      r.returnAgainst && (storedCalendarDate(r.date as string) ?? '') <= toDate
  );
  if (!sent.length) return [];
  const stockRows = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['referenceName', 'item', 'value'],
    filters: {
      referenceType: PurchaseReceipt,
      referenceName: ['in', sent.map((r) => String(r.name))],
    },
  })) as Row[];
  const least = 10 ** -decimalsOf(fyo);
  const out = new Map<string, RaisedByReturn & { account: string }>();
  const worth = new Map<string, number>();
  for (const s of stockRows) {
    const name = String(s.referenceName);
    worth.set(name, (worth.get(name) ?? 0) + Number(s.value ?? 0));
  }
  for (const r of sent) {
    const name = String(r.name);
    const raised = worth.get(name) ?? 0;
    if (raised < least) continue;
    const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['account', 'debit', 'credit'],
      filters: {
        referenceType: PurchaseReceipt,
        referenceName: name,
        reverted: false,
      },
    })) as Row[];
    // The other way round: the stock account has the same amount credited.
    const stock = rows.find(
      (x) =>
        ![open, cost].includes(String(x.account)) &&
        Math.abs(Number(x.credit ?? 0) - Number(x.debit ?? 0) - raised) < least
    );
    if (!stock) continue;
    const receipt = String(r.returnAgainst);
    const its = out.get(receipt) ?? {
      receipt,
      party: String(r.party ?? ''),
      items: [],
      returns: [],
      amount: fyo.pesa(0),
      entry: [],
      hasEntry: false,
      account: String(stock.account),
    };
    its.returns.push(name);
    its.amount = its.amount.add(fyo.pesa(raised.toFixed(decimalsOf(fyo))));
    its.items = [
      ...new Set([
        ...its.items,
        ...stockRows
          .filter((s) => s.referenceName === name)
          .map((s) => String(s.item)),
      ]),
    ].sort();
    out.set(receipt, its);
  }
  if (!out.size) return [];

  const list: RaisedByReturn[] = [];
  const onOpen = await entriesOnOpenGoods(fyo, toDate);
  for (const { account, ...its } of out.values()) {
    const invoices = async (filters: Record<string, unknown>) =>
      (
        (await fyo.db.getAllRaw(PurchaseInvoice, {
          fields: ['name'],
          filters: filters as Record<string, string>,
        })) as Row[]
      ).map((r) => String(r.name));
    const bills = await invoices({ backReference: its.receipt });
    const notes = bills.length
      ? await invoices({ returnAgainst: ['in', bills] })
      : [];
    const papers = [its.receipt, ...its.returns, ...bills, ...notes];
    const entries = [
      ...onOpen,
      ...(await entriesOnOpenGoods(fyo, toDate, account)),
    ].filter(
      (e, i, all) =>
        papers.some((p) => namesDocument(e.text, p)) &&
        all.findIndex((x) => x.name === e.name) === i
    );
    const moved = (of: string) =>
      fyo.pesa(
        entries
          .reduce((a, e) => a + (e.net.get(of) ?? 0), 0)
          .toFixed(decimalsOf(fyo))
      );
    // Its goods go out as the stock ledger has them, so stock in hand comes
    // up to that; the return's own amount leaves the open account; the rest
    // is the cost of the goods.
    const up = its.amount.mul(2).sub(moved(account));
    if (up.float < least) continue;
    const off = its.amount.add(moved(open)).neg();
    list.push({
      ...its,
      amount: up,
      entry: [
        { account, amount: up },
        { account: open, amount: off },
        { account: cost, amount: up.add(off).neg() },
      ].filter((x) => !x.amount.isZero()),
      hasEntry: entries.length > 0,
    });
  }
  return list.sort((a, b) => (a.receipt < b.receipt ? -1 : 1));
}
