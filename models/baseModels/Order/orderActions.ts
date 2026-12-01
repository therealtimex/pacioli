/**
 * Pacioli (#47, lead r16 item 4 (a), r28 item 4): the only ways an order's
 * status or a confirmed order's lines change. Each runs in one transaction
 * with its AuditRecord (kinds OrderConfirmed / OrderAmended / OrderClosed /
 * OrderCancelled), naming who and why. No approval: an order posts nothing
 * (lead r16, approval (a)).
 *
 *   draft      → confirmed   confirmOrder
 *   confirmed  → confirmed   amendOrder (lines: quantity, rate; new lines)
 *   confirmed  → closed      closeOrder (the rest is no longer expected)
 *   draft or confirmed → cancelled   cancelOrder, only while nothing made
 *                                    from it has posted
 */
import type { Fyo } from 'fyo';
import { ValidationError } from 'fyo/utils/errors';
import { uniqueRunStamp } from 'models/auditRun';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import { Money } from 'pesa';
import { Order, OrderStatus, withOrderPermit } from './Order';
import { orderHasPosted, orderProgress } from './orderProgress';

export type OrderRef = {
  schemaName: ModelNameEnum.SalesOrder | ModelNameEnum.PurchaseOrder;
  name: string;
};
type Who = { by: string; reason?: string; at?: string | Date };

export type AmendLine = {
  /** An existing line (its name); omit to add a line. */
  orderItem?: string;
  item?: string;
  /** In the stock unit. */
  quantity?: number;
  rate?: Money | number | string;
  tax?: string | null;
};

const KIND = {
  confirm: 'OrderConfirmed',
  amend: 'OrderAmended',
  close: 'OrderClosed',
  cancel: 'OrderCancelled',
} as const;

async function load(fyo: Fyo, ref: OrderRef) {
  return (await fyo.doc.getDoc(ref.schemaName, ref.name, {
    skipDocumentCache: true,
  })) as Order;
}

function snapshot(order: Order) {
  return {
    status: order.status,
    statusReason: order.statusReason ?? null,
    lines: (order.items ?? []).map((l) => ({
      orderItem: l.name,
      item: l.item,
      quantity: l.quantity,
      rate: l.rate?.float ?? null,
      tax: l.tax ?? null,
    })),
    grandTotal: order.grandTotal?.float ?? null,
  };
}

async function record(
  fyo: Fyo,
  order: Order,
  action: keyof typeof KIND,
  who: Who,
  fn: () => Promise<void>
) {
  const reason = (who.reason ?? '').trim();
  const by = (who.by ?? '').trim();
  if (!by) {
    throw new ValidationError(fyo.t`Who changes the order is required.`);
  }
  const source = `core:${action}Order`;
  const run = `${source}@${uniqueRunStamp(
    who.at ? new Date(who.at) : new Date()
  )}`;
  const before = snapshot(order);
  await withDbTransaction(fyo, async () => {
    await withOrderPermit(order, fn);
    await fyo.doc
      .getNewDoc(ModelNameEnum.AuditRecord, {
        name: `${run}#${order.name!}`,
        run,
        source,
        kind: KIND[action],
        targetType: order.schemaName,
        targetName: order.name,
        before: JSON.stringify(before),
        after: JSON.stringify(snapshot(order)),
        note: JSON.stringify({ by, reason }),
      })
      .sync();
  });
  return {
    order: order.name!,
    status: order.status,
    auditRecord: `${run}#${order.name!}`,
  };
}

function expect(
  fyo: Fyo,
  order: Order,
  allowed: OrderStatus[],
  action: string
) {
  if (!allowed.includes(order.status ?? 'draft')) {
    throw new ValidationError(
      fyo.t`Order ${order.name!} is ${
        order.status ?? 'draft'
      }: it can't be ${action}.`
    );
  }
}

export async function confirmOrder(fyo: Fyo, ref: OrderRef & Who) {
  const order = await load(fyo, ref);
  expect(fyo, order, ['draft'], 'confirmed');
  if (!order.items?.length) {
    throw new ValidationError(
      fyo.t`Order ${order.name!} has no lines to confirm.`
    );
  }
  return record(fyo, order, 'confirm', ref, async () => {
    await order.setAndSync({
      status: 'confirmed',
      statusReason: ref.reason ?? '',
    });
  });
}

/**
 * Changes a confirmed order's lines. A line's quantity can't go below what
 * is already delivered or billed (net of returns); a line can't be removed.
 */
export async function amendOrder(
  fyo: Fyo,
  ref: OrderRef & Who & { lines: AmendLine[] }
) {
  const order = await load(fyo, ref);
  expect(fyo, order, ['confirmed'], 'amended');
  if (!(ref.reason ?? '').trim()) {
    throw new ValidationError(fyo.t`An amendment needs a reason.`);
  }
  const progress = new Map(
    (await orderProgress(fyo, order)).map((p) => [p.orderItem, p])
  );
  return record(fyo, order, 'amend', ref, async () => {
    for (const change of ref.lines) {
      if (!change.orderItem) {
        if (!change.item || !change.quantity) {
          throw new ValidationError(
            fyo.t`A new order line needs an item and a quantity.`
          );
        }
        await order.append('items', {
          item: change.item,
          transferQuantity: change.quantity,
          ...(change.rate !== undefined
            ? { rate: fyo.pesa(String(change.rate)) }
            : {}),
          ...(change.tax !== undefined ? { tax: change.tax } : {}),
        });
        continue;
      }
      const line = order.items?.find((l) => l.name === change.orderItem);
      if (!line) {
        throw new ValidationError(
          fyo.t`Order ${order.name!} has no line ${change.orderItem}.`
        );
      }
      if (change.quantity !== undefined) {
        const p = progress.get(line.name!);
        const done = Math.max(p?.delivered ?? 0, p?.billed ?? 0);
        const asked = change.quantity * (line.unitConversionFactor ?? 1);
        if (asked < done) {
          throw new ValidationError(
            fyo.t`Line ${line.name!} (${line.item!}): ${asked} is below what is already delivered or billed (${done}).`
          );
        }
        await line.set('transferQuantity', change.quantity);
      }
      if (change.rate !== undefined) {
        await line.set('rate', fyo.pesa(String(change.rate)));
      }
      if (change.tax !== undefined) {
        await line.set('tax', change.tax);
      }
    }
    await order.sync();
  });
}

export async function closeOrder(fyo: Fyo, ref: OrderRef & Who) {
  const order = await load(fyo, ref);
  expect(fyo, order, ['confirmed'], 'closed');
  if (!(ref.reason ?? '').trim()) {
    throw new ValidationError(fyo.t`Closing an order needs a reason.`);
  }
  return record(fyo, order, 'close', ref, async () => {
    await order.setAndSync({ status: 'closed', statusReason: ref.reason });
  });
}

export async function cancelOrder(fyo: Fyo, ref: OrderRef & Who) {
  const order = await load(fyo, ref);
  expect(fyo, order, ['draft', 'confirmed'], 'cancelled');
  if (await orderHasPosted(fyo, order)) {
    throw new ValidationError(
      fyo.t`Order ${order.name!} can't be cancelled: documents made from it have posted. Close it instead.`
    );
  }
  return record(fyo, order, 'cancel', ref, async () => {
    await order.setAndSync({
      status: 'cancelled',
      statusReason: ref.reason ?? '',
    });
  });
}
