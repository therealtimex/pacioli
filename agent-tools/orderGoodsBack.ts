/**
 * Issue 486: goods that went back to the supplier before a bill made from their
 * order. Such a bill names no goods receipt, and its draft has all that is left
 * to bill, those too. So it asks whether they are on the supplier's invoice, as
 * one made from the receipt does (issue 425). Read by the order's lines, over
 * all their receipts and bills. Read live, for display only: nothing is refused.
 */
import type { Fyo } from 'fyo';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { goodsKey, q, str } from 'models/inventory/goodsBack';
import type { Raw } from 'models/inventory/goodsBack';
import { postedAt } from 'models/inventory/receiptBilling';
import { ModelNameEnum } from 'models/types';
import type { OnBill } from './backBeforeBill';
import { dateToISO } from './money';

const { PurchaseInvoice, PurchaseReceipt } = ModelNameEnum;

export interface OrderBack {
  /** By item and batch of the bill, what it can have of them. */
  asked: (OnBill & { key: string; back: number })[];
  receipts: string[];
  returns: { name: string; date: string }[];
}

interface Line {
  parent: string;
  item: string;
  orderItem: string;
  units: number;
}
interface Head {
  name: string;
  date: string;
  returnAgainst: string;
}

const total = (lines: Line[]) => q(lines.reduce((n, l) => n + l.units, 0));

const linesIn = async (
  fyo: Fyo,
  schemaName: string,
  field: 'parent' | 'orderItem',
  names: string[]
): Promise<Line[]> =>
  (
    (await fyo.db.getAllRaw(`${schemaName}Item`, {
      fields: ['parent', 'item', 'orderItem', 'quantity'],
      filters: { [field]: ['in', [...new Set(names)]] },
    })) as Raw[]
  ).map((l) => ({
    parent: str(l.parent),
    item: str(l.item),
    orderItem: str(l.orderItem),
    units: Number(l.quantity ?? 0),
  }));

/** The posted ones of these, or of what gives some of them back. */
const posted = async (
  fyo: Fyo,
  schemaName: string,
  field: 'name' | 'returnAgainst',
  names: string[]
): Promise<Head[]> =>
  names.length
    ? (
        (await fyo.db.getAllRaw(schemaName, {
          fields: ['name', 'date', 'returnAgainst'],
          filters: {
            [field]: ['in', [...new Set(names)]],
            ...{ submitted: true, cancelled: false },
          },
        })) as Raw[]
      ).map((r) => ({
        name: str(r.name),
        date: dateToISO(r.date) ?? '',
        returnAgainst: str(r.returnAgainst),
      }))
    : [];

export async function orderBack(bill: Invoice): Promise<OrderBack | null> {
  const { fyo } = bill;
  if (bill.schemaName !== PurchaseInvoice || bill.isReturn) return null;
  if (bill.backReference || bill.cancelled) return null;
  const own = (bill.items ?? []).filter((l) => l.orderItem && l.quantity);
  const orderItems = own.map((l) => str(l.orderItem));
  if (!orderItems.length) return null;

  const came = await linesIn(fyo, PurchaseReceipt, 'orderItem', orderItems);
  const parents = came.map((l) => l.parent);
  const receipts = (await posted(fyo, PurchaseReceipt, 'name', parents)).filter(
    (r) => !r.returnAgainst
  );
  const all = await posted(
    fyo,
    PurchaseReceipt,
    'returnAgainst',
    receipts.map((r) => r.name)
  );
  if (!all.length) return null;
  // A posted one had what went back until then. Two of one moment: by their day.
  const at = bill.submitted
    ? await postedAt(fyo, [bill.name!, ...all.map((r) => r.name)])
    : null;
  const until = at?.get(bill.name!) ?? '';
  const before = new Set(
    all
      .filter((r) =>
        at?.has(r.name)
          ? at.get(r.name)! < until
          : !at || r.date <= (dateToISO(bill.date) ?? '')
      )
      .map((r) => r.name)
  );
  if (!before.size) return null;

  const isHere = new Set([...receipts, ...all].map((r) => r.name));
  const moved = came.filter((l) => isHere.has(l.parent));
  const billLines = await linesIn(
    fyo,
    PurchaseInvoice,
    'orderItem',
    orderItems
  );
  const heads = new Map(
    (
      await posted(
        fyo,
        PurchaseInvoice,
        'name',
        billLines.map((l) => l.parent)
      )
    ).map((b) => [b.name, b])
  );
  const others = billLines.filter(
    (l) => heads.has(l.parent) && l.parent !== bill.name
  );
  const mineOf = new Map<string, number>();
  for (const l of own) {
    const line = str(l.orderItem);
    mineOf.set(line, q((mineOf.get(line) ?? 0) + Number(l.quantity)));
  }

  const asked = new Map<string, OrderBack['asked'][number]>();
  const from = new Set<string>();
  for (const [line, mine] of mineOf) {
    const isIts = (l: Line) => l.orderItem === line;
    const its = moved.filter(isIts);
    const gone = its.filter((l) => before.has(l.parent));
    const credited = others.filter(
      (l) => isIts(l) && heads.get(l.parent)!.returnAgainst
    );
    const more = q(mine + total(others.filter(isIts)) - total(its));
    const back = q(-total(gone));
    // Those that a debit note took off a bill, or new ones came for, are done.
    const untold = Math.min(mine, more, q(back + total(credited)));
    if (!(untold > 0)) continue;
    for (const l of gone) from.add(l.parent);
    const row = own.find((l) => str(l.orderItem) === line)!;
    const key = goodsKey(row);
    const had = asked.get(key);
    asked.set(key, {
      ...{ key, item: str(row.item), batch: str(row.batch), receipt: '' },
      leftOff: 0,
      untold: q((had?.untold ?? 0) + untold),
      missing: q((had?.missing ?? 0) + untold),
      more: q((had?.more ?? 0) + more),
      back: q((had?.back ?? 0) + back),
    });
  }
  if (!asked.size) return null;
  const returns = all.filter((r) => from.has(r.name));
  return {
    asked: [...asked.values()],
    receipts: [...new Set(returns.map((r) => r.returnAgainst))],
    returns: returns.map(({ name, date }) => ({ name, date })),
  };
}
