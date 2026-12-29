/**
 * Issue 451: customers' returns that the ledger has the wrong way round. At
 * average cost, goods that went back to a supplier can bring the cost of an
 * earlier sale below zero. Before issue 451 was repaired, a customer's return
 * of that sale raised the stock account where the stock ledger fell, by the
 * same amount. Nothing posts so any more. What is posted stays, and this names
 * it for Month end, while the two are apart both on `toDate` and with all that
 * is posted: an entry that corrects it in a later month ends it in the earlier
 * month too. Read-only.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { storedCalendarDate } from 'utils/dates';
import { EVERY_DAY } from './receiptBilling';
import { stockValueTie } from './stockReads';
import { decimalsOf } from './valuation';

export interface ReturnWrongWay {
  document: string;
  items: string[];
  /** How much the stock account is above the goods for it. */
  amount: Money;
}

export interface ReturnsWrongWay {
  returns: ReturnWrongWay[];
  /**
   * On `toDate` and today the stock account is above the value of the goods by
   * exactly these returns: nothing else is in it.
   */
  isExact: boolean;
}

type Row = Record<string, string | number | null>;

export async function customerReturnsWrongWay(
  fyo: Fyo,
  toDate: string
): Promise<ReturnsWrongWay | null> {
  const { Shipment, StockLedgerEntry, AccountingLedgerEntry } = ModelNameEnum;
  const back = new Map(
    (
      (await fyo.db.getAllRaw(Shipment, {
        fields: ['name', 'date', 'returnAgainst'],
        filters: {
          submitted: true,
          cancelled: false,
          returnAgainst: ['!=', ''],
        } as Record<string, unknown> as Record<string, boolean>,
      })) as Row[]
    )
      .filter((r) => r.returnAgainst)
      .map((r) => [String(r.name), storedCalendarDate(r.date as string) ?? ''])
  );
  if (!back.size) return null;
  const least = 10 ** -decimalsOf(fyo);
  const goods = new Map<string, { worth: Money; items: Set<string> }>();
  // In parts: SQLite takes 32,766 values in one question.
  const names = [...back.keys()];
  const moved: Row[] = [];
  for (let i = 0; i < names.length; i += 500)
    moved.push(
      ...((await fyo.db.getAllRaw(StockLedgerEntry, {
        fields: ['referenceName', 'item', 'value'],
        filters: {
          referenceType: Shipment,
          referenceName: ['in', names.slice(i, i + 500)],
        },
      })) as Row[])
    );
  for (const s of moved) {
    const name = String(s.referenceName);
    const its = goods.get(name) ?? { worth: fyo.pesa(0), items: new Set() };
    its.worth = its.worth.add(String(s.value ?? 0));
    its.items.add(String(s.item));
    goods.set(name, its);
  }
  const below = [...goods].filter(([, g]) => g.worth.float <= -least);
  if (!below.length) return null;

  const tie = await stockValueTie(fyo, toDate);
  const now = await stockValueTie(fyo, EVERY_DAY);
  if ([tie, now].some((x) => Math.abs(x.difference.float) < least)) return null;
  const accounts = new Set(tie.accounts.map((a) => a.account));
  const all: ReturnWrongWay[] = [];
  for (const [document, { worth, items }] of below) {
    const rows = (await fyo.db.getAllRaw(AccountingLedgerEntry, {
      fields: ['account', 'debit', 'credit'],
      filters: {
        referenceType: Shipment,
        referenceName: document,
        reverted: false,
      },
    })) as Row[];
    const posted = rows
      .filter((r) => accounts.has(String(r.account)))
      .reduce(
        (a, r) => a.add(String(r.debit ?? 0)).sub(String(r.credit ?? 0)),
        fyo.pesa(0)
      );
    // The other way round: the stock account rose by what the goods fell.
    if (Math.abs(posted.add(worth).float) >= least) continue;
    all.push({
      document,
      items: [...items].sort(),
      amount: posted.sub(worth),
    });
  }
  const returns = all
    .filter((r) => back.get(r.document)! <= toDate)
    .sort((a, b) => (a.document < b.document ? -1 : 1));
  if (!returns.length) return null;
  const isAll = ({ difference }: typeof tie, its: ReturnWrongWay[]) =>
    Math.abs(its.reduce((a, r) => a.add(r.amount), difference).float) < least;
  return { returns, isExact: isAll(tie, returns) && isAll(now, all) };
}
