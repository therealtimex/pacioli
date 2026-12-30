/**
 * Pacioli: goods of an order that may be invoiced already, on an invoice (or a
 * supplier's bill) that names no order. Up to v0.4.90 a closed order's goods
 * could only be invoiced that way. Pacioli can't tell whether it is for the
 * same goods, so it asks, and refuses nothing.
 *
 * Which ones: posted, of the same customer or supplier, dated from the order's
 * day on, naming no order, with units of an item that the order still has to
 * invoice and that no delivery covers (goodsAcrossYearEnd.ts); not those that
 * notes credited in full. One invoice can be named by two orders. Read live:
 * neither hashed nor signed.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { offeredOnClosed } from 'models/baseModels/Order/closedBilling';
import type { Order } from 'models/baseModels/Order/Order';
import { orderProgress } from 'models/baseModels/Order/orderProgress';
import { ModelNameEnum } from 'models/types';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import type { HouseholdWords } from 'regional/vnHouseholdTax';
import { OF_GOODS, undelivered } from './goodsAcrossYearEnd';
import { dayWords } from './lateBills';
import { numberIn } from './leavesOut';
import { ALSO_INVOICED } from './looseInvoiceWords';
import { addDays, dayOf, inParts, isLive } from './salesAcrossPeriods';
import type { Row } from './salesAcrossPeriods';
import type { MaybeTwiceView } from './viewTypes';

const {
  SalesInvoice,
  PurchaseInvoice,
  Shipment,
  PurchaseReceipt,
  SalesOrder,
  PurchaseOrder,
} = ModelNameEnum;
const NAMED = 5;
const EPS = 1e-9;
const text = (v: unknown) => String(v ?? '');

export interface LooseInvoice {
  name: string;
  date: string;
  goods: { item: string; units: number }[];
}

export async function looseInvoices(
  fyo: Fyo,
  order: { schemaName: string; party: string; since: string },
  items: string[],
  /** Drafts that a batch posts too: they count as posted. */
  also: string[] = []
): Promise<LooseInvoice[]> {
  if (!items.length) return [];
  const bought = order.schemaName === PurchaseOrder;
  const invoice = bought ? PurchaseInvoice : SalesInvoice;
  const isLoose = (r: Row) =>
    text(r.party) === order.party &&
    !r.order &&
    !r.returnAgainst &&
    dayOf(r) >= order.since;
  const near = async (schemaName: string, more: string[]) =>
    (
      (await fyo.db.getAllRaw(schemaName, {
        fields: [...OF_GOODS, 'order', ...more],
        filters: {
          party: order.party,
          submitted: true,
          cancelled: false,
          // A stored moment can be on another day here: read below.
          date: ['>=', addDays(order.since, -2)],
        },
      })) as Row[]
    ).filter((r) => isLive(r) && isLoose(r));
  const total = ['baseGrandTotal'];
  const posted = await near(invoice, total);
  const names = posted.map((r) => text(r.name));
  const credited = new Map<string, number>();
  for (const n of await inParts(
    fyo,
    invoice,
    ['name', 'returnAgainst', 'submitted', 'cancelled', ...total],
    'returnAgainst',
    names
  ))
    if (isLive(n)) {
      const of = text(n.returnAgainst);
      const amount = Math.abs(Number(n.baseGrandTotal ?? 0));
      credited.set(of, (credited.get(of) ?? 0) + amount);
    }
  const drafts = (
    await inParts(fyo, invoice, [...OF_GOODS, 'order'], 'name', also)
  ).filter((r) => !Number(r.cancelled) && !isLive(r) && isLoose(r));
  const invoices = [
    ...posted.filter((r) => {
      const off = credited.get(text(r.name)) ?? 0;
      return !off || off < Math.abs(Number(r.baseGrandTotal ?? 0)) - EPS;
    }),
    ...drafts.map((r) => ({ ...r, submitted: 1 })),
  ];
  if (!invoices.length) return [];
  const found = await undelivered(
    fyo,
    bought,
    await near(bought ? PurchaseReceipt : Shipment, []),
    invoices,
    new Set(items)
  );
  return invoices
    .map((r) => ({
      name: text(r.name),
      date: dayOf(r),
      goods: found
        .filter((x) => x.name === text(r.name))
        .map(({ item, units }) => ({ item, units })),
    }))
    .filter((x) => x.goods.length)
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.name.localeCompare(b.name, 'en', { numeric: true })
    );
}

const list = (all: HouseholdWords[]): HouseholdWords => ({
  en: all.map((w) => w.en).join(', '),
  vi: all.map((w) => w.vi).join(', '),
  pl: all.map((w) => w.pl).join(', '),
});
const goodsWords = (goods: LooseInvoice['goods']) =>
  list(
    goods.map(({ item, units }) =>
      fillReturnWords(
        { en: '{item} ({n})', vi: '{item} ({n})', pl: '{item} ({n})' },
        { item, n: numberIn(units) }
      )
    )
  );
const nameWords = {
  en: '{name} of {date}',
  vi: '{name} ngày {date}',
  pl: '{name} z {date}',
};
/** "SINV-1003 of 6 May 2026, SINV-1004 of …": at most five. */
export const looseNames = (its: LooseInvoice[]) =>
  list([
    ...its
      .slice(0, NAMED)
      .map((x) =>
        fillReturnWords(nameWords, { name: x.name, date: dayWords(x.date) })
      ),
    ...(its.length > NAMED ? [{ en: '…', vi: '…', pl: '…' }] : []),
  ]);
/** How many units of these goods are on them, together. */
export const looseUnits = (its: LooseInvoice[]) => {
  const by = new Map<string, number>();
  for (const { item, units } of its.flatMap((x) => x.goods))
    by.set(item, (by.get(item) ?? 0) + units);
  return goodsWords([...by].map(([item, units]) => ({ item, units })));
};

/** Those of these documents that are drafts. */
const openDrafts = async (fyo: Fyo, schemaName: string, names: string[]) =>
  (
    await inParts(
      fyo,
      schemaName,
      ['name', 'submitted', 'cancelled'],
      'name',
      names
    )
  )
    .filter((r) => !Number(r.submitted) && !Number(r.cancelled))
    .map((r) => text(r.name));

/** Beside a draft invoice of an order, also one made from its delivery. */
export async function alsoInvoicedNote(
  doc: Doc,
  also: string[] = []
): Promise<MaybeTwiceView | null> {
  const { fyo, schemaName } = doc;
  const bought = schemaName === PurchaseInvoice;
  if (!bought && schemaName !== SalesInvoice) return null;
  if (!doc.order || doc.returnAgainst || doc.submitted || doc.cancelled)
    return null;
  const orderSchema = bought ? PurchaseOrder : SalesOrder;
  const order = (await fyo.doc.getDoc(orderSchema, text(doc.order), {
    skipDocumentCache: true,
  })) as Order;
  // This draft's units by order line, and those of the batch's other drafts.
  const own = new Map<string, number>();
  const others = await inParts(
    fyo,
    `${schemaName}Item`,
    ['parent', 'orderItem', 'quantity'],
    'parent',
    await openDrafts(
      fyo,
      schemaName,
      also.filter((name) => name !== doc.name)
    )
  );
  for (const l of [...((doc.items ?? []) as Doc[]), ...others])
    if (l.orderItem)
      own.set(
        text(l.orderItem),
        (own.get(text(l.orderItem)) ?? 0) + Number(l.quantity ?? 0)
      );
  const drafted = new Set(
    ((doc.items ?? []) as Doc[]).map((l) => text(l.orderItem)).filter(Boolean)
  );
  const open = new Map<string, { offered: number; asked: number }>();
  for (const p of await orderProgress(fyo, order)) {
    const offered = p.deliveryTracked
      ? offeredOnClosed({ ...p, billingDrafts: 0 })
      : 0;
    if (offered <= EPS || !drafted.has(p.orderItem)) continue;
    const its = open.get(p.item) ?? { offered: 0, asked: 0 };
    its.offered += offered;
    its.asked += own.get(p.orderItem) ?? 0;
    open.set(p.item, its);
  }
  const all = await looseInvoices(
    fyo,
    {
      schemaName: orderSchema,
      party: text(doc.party),
      since: dayOf(order as unknown as Row),
    },
    [...open.keys()],
    also.filter((name) => name !== doc.name)
  );
  // Both fit into what was delivered: nothing would be invoiced twice, for
  // whatever goods the other one is. So a draft lowered to the rest is silent.
  const tooMany = (item: string) => {
    const { offered, asked } = open.get(item)!;
    const units = all
      .flatMap((x) => x.goods)
      .filter((g) => g.item === item)
      .reduce((n, g) => n + g.units, 0);
    return asked + units > offered + EPS;
  };
  const found = all
    .map((x) => ({ ...x, goods: x.goods.filter((g) => tooMany(g.item)) }))
    .filter((x) => x.goods.length);
  if (!found.length) return null;
  const words = ALSO_INVOICED[bought ? 'purchase' : 'sale'];
  const rest = found.slice(NAMED).map(({ name, date }) => ({ name, date }));
  return {
    of: schemaName,
    count: found.length,
    documents: found.slice(0, NAMED).map((x) => {
      const vars = {
        name: x.name,
        date: dayWords(x.date),
        items: goodsWords(x.goods),
      };
      const fact = fillReturnWords(words.fact, vars);
      const todo = words.todo;
      return {
        name: x.name,
        date: x.date,
        items: x.goods.map((g) => g.item),
        words: {
          en: `${fact.en} ${todo.en}`,
          vi: `${fact.vi} ${todo.vi}`,
          pl: `${fact.pl} ${todo.pl}`,
        },
        fact,
      };
    }),
    ...(rest.length ? { others: rest } : {}),
  };
}

/** For the answer that drafted it: the question, and what to do after it. */
export async function alsoInvoiced(doc: Doc) {
  const its = await alsoInvoicedNote(doc);
  if (!its) return null;
  const invoices = its.documents.map(({ fact: _, ...x }) => x);
  const names = [...invoices, ...(its.others ?? [])]
    .map((x) => x.name)
    .join(' or ');
  const bought = its.of === PurchaseInvoice;
  return {
    count: its.count,
    invoices,
    ifSame: `Ask the Human whether ${names} is for these goods, and wait for the answer before request_approval. For all of them: discard_draft this draft. For some of them: lower its quantity to the rest (update_draft_invoice, each line with the orderItem it has). For other goods: go on.${
      bought
        ? ` If ${names} was for these goods, don't bill the receipt again. If the company can deduct VAT and both have the same price, leave them as they are: goods received, not yet invoiced is at 0 for the two, though the report lists both. Otherwise the VAT or the difference stays there: see issue 460.`
        : ''
    } The order goes on asking, as Pacioli doesn't store the answer: don't ask the Human the same again.`,
  };
}
