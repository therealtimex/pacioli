/**
 * Pacioli: what the owner has to know about invoices of a closed order
 * (models/baseModels/Order/closedBilling.ts). Read live, never signed; it
 * refuses nothing.
 *
 * - `closedOrder` on an approval: units that went back are on a draft invoice
 *   and no note takes them off (more than is offered, not more than posts);
 *   or, on the cancel of a posted invoice, units that can't be invoiced from
 *   the order again, as nothing was delivered for them.
 * - `deliveredNotInvoiced` on an order, before it is closed and after.
 */
import type { Fyo } from 'fyo';
import {
  closedLine,
  mostOnClosed,
  offeredOnClosed,
} from 'models/baseModels/Order/closedBilling';
import type { Order } from 'models/baseModels/Order/Order';
import { orderProgress } from 'models/baseModels/Order/orderProgress';
import type { OrderLineProgress } from 'models/baseModels/Order/orderProgress';
import { ModelNameEnum } from 'models/types';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import type { HouseholdWords } from 'regional/vnHouseholdTax';
import {
  CLOSED_ORDER_LINE as LINE,
  NOT_AGAIN,
  NUMBER_ON_BOTH,
  SERVICES,
  TO_INVOICE,
  WENT_BACK,
} from './closedOrderWords';
import { numberIn } from './leavesOut';
import { looseInvoices, looseNames, looseUnits } from './looseInvoices';
import { MAYBE_INVOICED } from './looseInvoiceWords';
import type { ClosedOrderView, DeliveredNotInvoicedView } from './viewTypes';

const { SalesInvoice, PurchaseInvoice, SalesOrder, PurchaseOrder } =
  ModelNameEnum;
const EPS = 1e-9;
const q = (n: number) => Math.round(n * 1e9) / 1e9;
const lineOf = ({ item, units }: { item: string; units: number }) =>
  fillReturnWords(
    { en: LINE, vi: LINE, pl: LINE },
    { item, units: numberIn(units) }
  );

/** Units on this draft that went back and that no note takes off. */
function backOn(p: OrderLineProgress, own: number): number {
  const { delivered, invoiced } = closedLine(p);
  const noted = Math.min(p.billingReturned, p.deliveryReturned);
  const open = delivered - p.deliveryReturned + noted - invoiced;
  // The draft itself is among the drafts.
  const over = Math.max(own, p.billingDrafts) - Math.max(0, open);
  return q(Math.max(0, Math.min(own, over, p.deliveryReturned - noted)));
}

/** Units of this posted invoice that the order won't take again. */
const lostWith = (p: OrderLineProgress, own: number): number =>
  q(Math.max(0, own - mostOnClosed({ ...p, billed: q(p.billed - own) })));

const plusNumber = (fyo: Fyo, words: HouseholdWords): HouseholdWords => {
  if (fyo.singles.SystemSettings?.countryCode !== 'vn') return words;
  const { en, vi, pl } = NUMBER_ON_BOTH;
  return {
    en: `${words.en} ${en}`,
    vi: `${words.vi} ${vi}`,
    pl: `${words.pl} ${pl}`,
  };
};

/** Beside an invoice of a closed order, or the cancel of one. */
export async function withClosedOrder(
  fyo: Fyo,
  approval: { schemaName: string; name: string; action?: string }
): Promise<{ closedOrder?: ClosedOrderView }> {
  const { schemaName, name } = approval;
  const bought = schemaName === PurchaseInvoice;
  if (!bought && schemaName !== SalesInvoice) return {};
  const [doc] = (await fyo.db.getAllRaw(schemaName, {
    fields: [
      ...['name', 'order', 'returnAgainst', 'backReference'],
      ...['submitted', 'cancelled'],
    ],
    filters: { name },
  })) as Record<string, string | number | null>[];
  if (!doc?.order || doc.returnAgainst || Number(doc.cancelled)) return {};
  const isCancel = approval.action === 'cancel';
  if (isCancel !== !!Number(doc.submitted)) return {};
  // Made from a receipt or shipment: goodsBackNote.ts says it.
  if (!isCancel && doc.backReference) return {};
  const orderSchema = bought ? PurchaseOrder : SalesOrder;
  const [head] = (await fyo.db.getAllRaw(orderSchema, {
    fields: ['name', 'status'],
    filters: { name: String(doc.order) },
  })) as { name: string; status: string | null }[];
  if (head?.status !== 'closed') return {};
  const rows = (await fyo.db.getAllRaw(`${schemaName}Item`, {
    fields: ['orderItem', 'quantity'],
    filters: { parent: name },
  })) as { orderItem: string | null; quantity: unknown }[];
  const own = new Map<string, number>();
  for (const { orderItem: line, quantity } of rows)
    if (line) own.set(line, (own.get(line) ?? 0) + Number(quantity ?? 0));
  const order = (await fyo.doc.getDoc(orderSchema, head.name, {
    skipDocumentCache: true,
  })) as Order;
  const goods = (await orderProgress(fyo, order)).flatMap((p) => {
    const n = own.get(p.orderItem) ?? 0;
    const units = n > 0 ? (isCancel ? lostWith : backOn)(p, n) : 0;
    return units > EPS ? [{ item: p.item, units }] : [];
  });
  if (!goods.length) return {};
  const words = (isCancel ? NOT_AGAIN : WENT_BACK)[
    bought ? 'purchase' : 'sale'
  ];
  return {
    closedOrder: {
      kind: isCancel ? 'cancel' : 'back',
      order: head.name,
      goods,
      lines: goods.map(lineOf),
      words: fillReturnWords(
        isCancel && bought ? plusNumber(fyo, words) : words,
        { order: head.name }
      ),
    },
  };
}

interface OrderSaid {
  schemaName: string;
  status: string;
  party: string;
  /** The order's day. */
  since: string;
}

/** Of a confirmed or closed order; nothing when all of it is invoiced. */
export async function deliveredNotInvoiced(
  fyo: Fyo,
  { schemaName, status, ...order }: OrderSaid,
  progress: OrderLineProgress[]
): Promise<{ deliveredNotInvoiced?: DeliveredNotInvoicedView }> {
  if (status !== 'confirmed' && status !== 'closed') return {};
  const list = (tracked: boolean, of: (p: OrderLineProgress) => number) =>
    progress.flatMap((p) => {
      const units = p.deliveryTracked === tracked ? of(p) : 0;
      const { orderItem, item } = p;
      return units > EPS ? [{ orderItem, item, units }] : [];
    });
  // What is in a draft isn't invoiced yet.
  const goods = list(true, (p) => offeredOnClosed({ ...p, billingDrafts: 0 }));
  const services = list(false, (p) => q(p.ordered - p.billed));
  if (!goods.length && !services.length) return {};
  const side = schemaName === PurchaseOrder ? 'purchase' : 'sale';
  const service = SERVICES[side][status];
  const isLate = side === 'purchase' && status === 'closed';
  // Invoices without an order may be for some of these goods already.
  const loose = await looseInvoices(fyo, { schemaName, ...order }, [
    ...new Set(goods.map((g) => g.item)),
  ]);
  const named = new Set(loose.flatMap((x) => x.goods.map((g) => g.item)));
  const says = [
    {
      its: goods.filter((g) => named.has(g.item)),
      words: fillReturnWords(MAYBE_INVOICED[side], {
        invoices: looseNames(loose),
        units: looseUnits(loose),
      }),
    },
    {
      its: goods.filter((g) => !named.has(g.item)),
      words: TO_INVOICE[side][status],
    },
    { its: services, words: isLate ? plusNumber(fyo, service) : service },
  ]
    .filter((x) => x.its.length)
    .map(({ its, words }) => {
      const lines = its.map(lineOf);
      const of = (l: keyof HouseholdWords) => lines.map((w) => w[l]).join('; ');
      const items = { en: of('en'), vi: of('vi'), pl: of('pl') };
      return fillReturnWords(words, { items });
    });
  const all = (l: keyof HouseholdWords) =>
    says.map((w) => w[l]).join(loose.length ? '\n' : ' ');
  const words = { en: all('en'), vi: all('vi'), pl: all('pl') };
  const maybe = loose.length ? { maybeInvoiced: loose } : {};
  return { deliveredNotInvoiced: { goods, services, ...maybe, words } };
}
