/**
 * Pacioli (#47, lead r16 item 4 (a), r28 item 4): the only ways an order's
 * status or a confirmed order's lines change. Each runs in one transaction
 * with its AuditRecord (kinds OrderConfirmed / OrderAmended / OrderClosed /
 * OrderCancelled), naming who and why. No approval: an order posts nothing
 * (lead r16, approval (a)); except (#53) a purchase order above the
 * sign-off threshold, whose confirm the gate allows only with a Human's
 * approval (orderSignoff.ts), named in its OrderConfirmed record.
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
import { checkConfirmGate, getPostingGate } from 'models/posting/gate';
import {
  contentHashOf,
  orderContent,
  PostingContent,
} from 'models/posting/postingContent';
import { Order, OrderStatus, withOrderPermit } from './Order';
import { orderHasPosted, orderProgress } from './orderProgress';
import { assertTaxSides } from '../Tax/wrongSide';
import { assertAmendCovered, signOffRequirement } from './orderSignoff';

export type OrderRef = {
  schemaName: ModelNameEnum.SalesOrder | ModelNameEnum.PurchaseOrder;
  name: string;
};
type Who = {
  by: string;
  reason?: string;
  at?: string | Date;
  /** #53: the caller's idempotency key, recorded when an approval is used. */
  key?: string;
};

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

/**
 * Issue 190: what is stored is what was checked. The save runs the order's
 * formulas again, so the stored order is read back and compared, inside the
 * transaction: anything else than the content the sign-off saw is refused
 * and undone, whatever changed it.
 */
async function assertStoredAs(order: Order, checked: PostingContent) {
  const stored = orderContent(
    await load(order.fyo, {
      schemaName: order.schemaName,
      name: order.name!,
    } as OrderRef)
  );
  if (contentHashOf(stored) === contentHashOf(checked)) {
    return;
  }
  throw new ValidationError(
    order.fyo
      .t`Order ${order.name!} would be saved with other figures than were checked (a total of ${String(
      stored.grandTotal
    )}, not ${String(
      checked.grandTotal
    )}). Nothing was changed; read it again before you go on.`
  );
}

/**
 * Closing and cancelling write the status and its reason, and nothing else:
 * a full save would work the lines and totals out again.
 */
async function writeStatus(order: Order, status: OrderStatus, reason: string) {
  order._updateModifiedMetaValues();
  await order.fyo.db.update(order.schemaName, {
    name: order.name!,
    status,
    statusReason: reason,
    modified: order.modified as Date,
    modifiedBy: order.modifiedBy as string,
  });
  order.status = status;
  order.statusReason = reason;
  void order.fyo.doc.observer.trigger(`sync:${order.schemaName}`, order.name);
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
  fn: () => Promise<void | Record<string, unknown>>,
  /** The order as stored, when `order` has been worked out since it loaded. */
  before = snapshot(order)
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
  let extra: Record<string, unknown> = {};
  await withDbTransaction(fyo, async () => {
    extra = (await withOrderPermit(order, fn)) ?? {};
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
        note: JSON.stringify({ by, reason, ...extra }),
      })
      .sync();
  });
  return {
    order: order.name!,
    status: order.status,
    auditRecord: `${run}#${order.name!}`,
    ...extra,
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
  // Issue 190: as the save will write it, so what is checked below is what is
  // stored (request_approval and get_order project a draft the same way).
  const before = snapshot(order);
  await order.runFormulas();
  // Before anyone is asked about a total a line at 0 leaves wrong.
  order.assertLineQuantities();
  // Issue 261: a draft from before orders refused the other side's tax.
  await assertTaxSides(order);
  // #53: a purchase order above the sign-off threshold is confirmed only
  // with an approval the gate allows (fail closed); below it, a current
  // approval is still used and named (lead r52 D4).
  const { required } = await signOffRequirement(order);
  const content = orderContent(order);
  return record(
    fyo,
    order,
    'confirm',
    ref,
    async () => {
      // A sales order never asks (lead r52 D5).
      const approval =
        order.schemaName === ModelNameEnum.PurchaseOrder
          ? await checkConfirmGate(order, content, required)
          : null;
      await order.setAndSync({
        status: 'confirmed',
        statusReason: ref.reason ?? '',
      });
      await assertStoredAs(order, content);
      if (approval) {
        await getPostingGate(fyo)?.confirmed?.(fyo, approval, {
          agentId: ref.by,
          key: ref.key ?? '',
        });
      }
      return approval ? { approval } : {};
    },
    before
  );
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
  // Issue 190: an order an earlier version saved with a line at 0 isn't put
  // right by the way, whichever line is amended and whatever conversions its
  // item has by now.
  const zero = (order.items ?? []).findIndex((l) => !(Number(l.quantity) > 0));
  if (zero >= 0) {
    throw new ValidationError(
      fyo.t`Row ${zero + 1} (${order.items![zero]
        .item!}) was saved with a quantity of 0, so this order can't be amended. Cancel it and make it again; if part of it has been delivered or billed, close it and order the rest again.`
    );
  }
  const progress = new Map(
    (await orderProgress(fyo, order)).map((p) => [p.orderItem, p])
  );
  // #53 (lead r52 change B): what each line was, for the sign-off check.
  const was = new Map(
    (order.items ?? []).map((l) => [
      l.name!,
      {
        quantity: l.quantity ?? 0,
        rate: l.rate ?? fyo.pesa(0),
        tax: l.tax || null,
      },
    ])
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
    await order.runFormulas();
    // Issue 261: only the lines whose tax this sets. Another line on the other
    // side's tax, from before, doesn't stop an amendment.
    const added = ref.lines.filter((l) => !l.orderItem);
    await assertTaxSides(
      order,
      (row) => {
        const before = was.get(row.name as string);
        return !before || before.tax !== (row.tax || null);
      },
      (line) =>
        line > was.size && added[line - was.size - 1]?.tax === undefined
    );
    await assertAmendCovered(order, was);
    const content = orderContent(order);
    await order.sync();
    await assertStoredAs(order, content);
  });
}

export async function closeOrder(fyo: Fyo, ref: OrderRef & Who) {
  const order = await load(fyo, ref);
  expect(fyo, order, ['confirmed'], 'closed');
  if (!(ref.reason ?? '').trim()) {
    throw new ValidationError(fyo.t`Closing an order needs a reason.`);
  }
  return record(fyo, order, 'close', ref, async () => {
    await writeStatus(order, 'closed', ref.reason ?? '');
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
    await writeStatus(order, 'cancelled', ref.reason ?? '');
    // #53: its open confirm approvals lapse.
    await getPostingGate(fyo)?.orderClosed?.(
      fyo,
      { schemaName: order.schemaName, name: order.name! },
      'cancelled'
    );
  });
}
