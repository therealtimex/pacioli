/**
 * Task lp1 (Refs #179, #180): a till session's unposted returns of sales that
 * redeemed points, recorded before the till refused them. None can post, so
 * the close, the discard and the session's page all ask here which there are,
 * what was paid back, and whether one can be discarded now.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { discardCovers } from '../lapse';
import type { DiscardCovers } from '../lapse';
import { pointsReturnOf } from '../redeemedReturn';
import type { PointsReturn } from '../redeemedReturn';

/**
 * What the session's payments put against one of its documents; with `cash`
 * (the till's cash method), only what went through the drawer.
 */
export async function paidFor(
  fyo: Fyo,
  session: string,
  name: string,
  cash?: string
) {
  const payments = (
    (await fyo.db.getAllRaw(ModelNameEnum.Payment, {
      fields: ['name', 'paymentMethod'],
      filters: { tillSession: session, cancelled: false },
    })) as { name: string; paymentMethod?: string | null }[]
  ).filter((p) => !cash || (p.paymentMethod || cash) === cash);
  if (!payments.length) {
    return fyo.pesa(0);
  }
  const rows = (await fyo.db.getAllRaw('PaymentFor', {
    fields: ['amount'],
    filters: {
      parent: ['in', payments.map((p) => p.name)],
      referenceName: name,
    },
  })) as { amount: unknown }[];
  return rows.reduce(
    (a, r) => a.add(fyo.pesa((r.amount as string) ?? 0)),
    fyo.pesa(0)
  );
}

/** The session's such returns, by name. */
export async function heldPointsReturns(
  fyo: Fyo,
  session: string
): Promise<PointsReturn[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: ['name'],
    filters: {
      tillSession: session,
      submitted: false,
      cancelled: false,
      redeemLoyaltyPoints: true,
    },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string }[];
  const out: PointsReturn[] = [];
  for (const { name } of rows) {
    const doc = await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, name, {
      skipDocumentCache: true,
    });
    const r = await pointsReturnOf(fyo, doc, await paidFor(fyo, session, name));
    if (r) out.push(r);
  }
  return out;
}

/**
 * The session's approved batch as the discard of `invoice` would lapse it, by
 * lapse.ts's rule as it stands: its submit of it was refused, and recorded.
 * Empty while the batch still covers it, or anything else does.
 */
export async function lapsingBatch(
  fyo: Fyo,
  batch: string,
  invoice: string
): Promise<DiscardCovers['lapsing']> {
  const covers = await discardCovers(fyo, ModelNameEnum.SalesInvoice, invoice);
  if (covers.approvals.length || covers.batches.length) return [];
  return covers.lapsing.filter(
    (l) => l.id === batch && l.kind === 'batch' && !l.closing
  );
}
