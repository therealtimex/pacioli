/**
 * Task lp1 (Refs #179): a return of a sale that redeemed loyalty points can't
 * post (Invoice.redeemedReturnRefusal, which the submit asks too), and its
 * draft's figures are wrong. So no approval is requested for one, and one
 * already waiting can only be rejected.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { returnedPointsSpentWords } from 'models/helpers';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { quantityText } from 'models/inventory/quantities';
import { leaveCancelWaiting } from './cancelWords';
import { AgentToolError } from './errors';
import { moneyToString } from './money';
import { notPostable } from './outflowsPostable';

/** The core's words for why `doc` can't post, or null. */
export function redeemedReturnRefusal(doc: Doc): string | null {
  return (doc as Partial<Invoice>).redeemedReturnRefusal?.() ?? null;
}

const refusal = (doc: Doc, field: string, message: string) =>
  new AgentToolError('BUSINESS_RULE_VIOLATION', message, {
    field,
    reason: 'REDEEMED_RETURN',
    schemaName: doc.schemaName,
    name: doc.name as string,
  });

/** One approval's request. */
export function assertNotRedeemedReturn(doc: Doc, field: string): void {
  const words = redeemedReturnRefusal(doc);
  if (words)
    throw refusal(
      doc,
      field,
      `${field}: ${notPostable(doc, words)} No approval was requested.`
    );
}

/** The decision to approve `what` ("Approval APR-…", "Approval batch APB-…"). */
export function assertRedeemedReturnNotApproved(
  doc: Doc,
  what: string,
  batch: boolean
): void {
  const words = redeemedReturnRefusal(doc);
  if (words)
    throw refusal(
      doc,
      'id',
      `${what} can't be approved: ${notPostable(
        doc,
        words
      )} Nothing was approved; reject ${batch ? 'the batch' : 'it'}.`
    );
}

/**
 * Issue 201: a cancel of a return whose points other sales have used since
 * can't happen (the core's beforeCancel refuses it). Said at the request and
 * at the decision (`what`) too.
 */
export async function assertReturnedPointsUnspent(
  doc: Doc,
  field: string,
  what?: string
): Promise<void> {
  if (!doc.isReturn || !doc.redeemLoyaltyPoints) return;
  const words = await returnedPointsSpentWords(doc as Invoice);
  if (!words) return;
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    what
      ? `${what} can't be approved: ${words} ${leaveCancelWaiting()}`
      : `${field}: ${words} No approval was requested.`,
    {
      field,
      reason: 'RETURNED_POINTS_USED',
      schemaName: doc.schemaName,
      name: doc.name as string,
    }
  );
}

/**
 * A till's return that can't post: what it paid back, and what of it was too
 * much. Of a points sale, or (`overSale`, issue 192) one that gave back more
 * than was paid (overReturn.ts).
 */
export type PointsReturn = {
  invoice: string;
  returnAgainst: string;
  paidBack: string;
  tooMuch: string;
  overSale?: true;
  /**
   * Issue 213, with overSale: saved with a positive quantity, so its figures
   * are wrong. It can have paid back too little (tooMuch is then 0).
   */
  positive?: true;
  /**
   * Issue 222, with overSale: paid back as a part return while an earlier
   * return of the same sale in the session wasn't posted yet. Posted after
   * it, it gives back `now`, so it can't post as approved. Made again, it
   * gives back `now`: the customer already has paidBack.
   */
  stale?: { now: string };
  /** What of it was paid from the drawer: the count is short by it. */
  inCash?: string;
  /** What of it wasn't, by payment method. */
  outsideDrawer?: { method: string; amount: string }[];
  /** Issue 192: discarded, and since made again: the return that did. */
  madeAgain?: string;
  /** And not paid back the way the money was: the books are to be corrected. */
  otherWay?: true;
};

/** What a return takes back, by item; kept on its discard's record. */
export type ReturnedGoods = { item: string; quantity: number }[];

/**
 * Money a till paid back outside the drawer for a return that was then
 * discarded: it left the bank, the cash count can't show it, and the books
 * don't hold it. It has to be recorded (lead, 12-16).
 */
export type OutsideBooks = {
  invoice: string;
  returnAgainst: string;
  method: string;
  amount: string;
  /** Issue 192: what of it was too much. The return is made again for the rest. */
  tooMuch?: string;
  /** Issue 213: the new return can give back more than this one did. */
  positive?: true;
  /** Issue 222: what the new return gives back: the customer already has `amount`. */
  givesNow?: string;
  /** Issue 192: from the drawer. Only of a return that gave back too much. */
  cash?: true;
  /**
   * Issue 192: the return that was made again. Found by its goods, so it is
   * always named. Only the rest is left to record; of cash, nothing.
   */
  madeAgain?: string;
  /** But not paid back the way the money was: to be corrected. */
  otherWay?: true;
};

/** The session's, from its discards' records, whatever its status. */
export async function outsideBooksOf(
  fyo: Fyo,
  session: string
): Promise<OutsideBooks[]> {
  return (await discardedPointsReturns(fyo, session, [])).flatMap((r) =>
    outsideBooks(r)
  );
}

/**
 * A return that gave back too much is made again, so its cash is said too
 * (Product/UX, 12-17): the shortage alone doesn't tell anyone to do it, nor
 * that the customer already has the money. Once it is made again the row says
 * by which return: the match is by goods, so a person must be able to see it.
 */
export function outsideBooks(r: PointsReturn): OutsideBooks[] {
  const of = {
    invoice: r.invoice,
    returnAgainst: r.returnAgainst,
    ...(r.overSale ? { tooMuch: r.tooMuch } : {}),
    ...(r.positive ? { positive: r.positive } : {}),
    ...(r.stale ? { givesNow: r.stale.now } : {}),
    ...(r.madeAgain ? { madeAgain: r.madeAgain } : {}),
    ...(r.otherWay ? { otherWay: r.otherWay } : {}),
  };
  return [
    ...(r.overSale && Number(r.inCash ?? 0) > 0
      ? [
          {
            ...of,
            method: 'Cash',
            amount: r.inCash as string,
            cash: true as const,
          },
        ]
      : []),
    ...(r.outsideDrawer ?? []).map((o) => ({ ...of, ...o })),
  ];
}

/** The same, in words for an agent; empty when there is none. */
export function outsideBooksWords(rows: OutsideBooks[]): string {
  return rows
    .map((o) => {
      const by = o.cash ? 'in cash' : `by ${o.method}`;
      if (o.cash && o.madeAgain && !o.otherWay)
        return ` ${o.invoice} was made again as ${o.madeAgain}.`;
      const paid = ` ${o.amount} was paid back ${by} for ${o.returnAgainst}. Discarding the return doesn't record that`;
      const record =
        'when the bank line comes in, or with a journal entry the owner approves.';
      if (!o.tooMuch)
        return `${paid}: if the books don't have it yet, record it ${record}`;
      if (o.madeAgain && o.otherWay)
        return `${paid}. It was made again as ${o.madeAgain}, but recorded with another payment method than the money was paid back by. The owner or the accountant has to correct it.`;
      if (o.madeAgain && !Number(o.tooMuch))
        return `${paid}. It was made again as ${o.madeAgain}.`;
      if (o.madeAgain)
        return `${paid}. It was made again as ${o.madeAgain}. If the books don't have the other ${o.tooMuch} yet, record it ${record}`;
      if (o.givesNow) return `${paid}. ${madeAgainWords(o, by, record)}`;
      return `${paid}. If it hasn't been made again yet, make the return again once, paid back ${by}. ${
        o.positive
          ? `The customer already has the ${o.amount}: hand over only what the new return gives back beyond that.`
          : 'Hand over nothing: the customer already has the money.'
      } ${
        o.cash && o.positive
          ? ''
          : o.cash
          ? `The next count will be over by the new return's amount.`
          : Number(o.tooMuch)
          ? `Record the other ${o.tooMuch} ${record}`
          : ''
      }`.trimEnd();
    })
    .join('');
}

/**
 * Issue 222: a return paid back before an earlier one of the same sale
 * posted, discarded: made again, it gives back `givesNow`, and the customer
 * already has `amount`. What changes hands, and what the next count shows.
 */
function madeAgainWords(o: OutsideBooks, by: string, record: string): string {
  const decimals = (o.amount.split('.')[1] ?? '').length;
  const fmt = (n: number) => n.toFixed(decimals);
  const had = Number(o.amount);
  const now = Number(o.givesNow);
  const hand =
    now > had
      ? `The customer already has the ${o.amount}: hand over only ${fmt(
          now - had
        )}.`
      : `Hand over nothing: the customer already has the ${o.amount}${
          now < had ? `, ${fmt(had - now)} more than it gives back` : ''
        }.`;
  const then = o.cash
    ? ` The next count will be over by ${fmt(
        Math.min(had, now)
      )}, because that money has left the drawer already.`
    : now < had
    ? ` Record the other ${fmt(had - now)} ${record}`
    : '';
  return `If it hasn't been made again yet, make the return again once, paid back ${by}: it gives back ${String(
    o.givesNow
  )}. ${hand}${then}`;
}

/**
 * Too much = paid back less the returned goods' share, by value, of what the
 * customer paid for the sale (its total, after the points). Said to the owner,
 * never posted: how such a return should split money and points is for the
 * plan that supports them.
 */
export async function pointsReturnOf(
  fyo: Fyo,
  doc: Doc,
  paidBack: Money
): Promise<PointsReturn | null> {
  if (!redeemedReturnRefusal(doc) || !doc.returnAgainst) return null;
  const sale = (await fyo.doc.getDoc(
    ModelNameEnum.SalesInvoice,
    doc.returnAgainst as string
  )) as Invoice;
  const sold = sale.netTotal?.float ?? 0;
  const share = sold
    ? Math.min(1, Math.abs((doc as Invoice).netTotal?.float ?? 0) / sold)
    : 1;
  const due = (sale.grandTotal ?? fyo.pesa(0)).mul(quantityText(share));
  const over = paidBack.sub(due);
  return {
    invoice: doc.name as string,
    returnAgainst: sale.name as string,
    paidBack: moneyToString(paidBack),
    tooMuch: moneyToString(over.isPositive() ? over : fyo.pesa(0)),
  };
}

/** What each of these returns takes back, by item. */
export async function returnedGoods(
  fyo: Fyo,
  names: string[]
): Promise<Map<string, ReturnedGoods>> {
  const rows = (await fyo.db.getAllRaw('SalesInvoiceItem', {
    fields: ['parent', 'item', 'quantity'],
    filters: { parent: ['in', names] },
  })) as { parent: string; item: string; quantity: unknown }[];
  return new Map(
    names.map((name) => {
      const by = new Map<string, number>();
      for (const r of rows)
        if (r.parent === name)
          by.set(
            r.item,
            (by.get(r.item) ?? 0) + Math.abs(Number(r.quantity ?? 0))
          );
      return [name, [...by].map(([item, quantity]) => ({ item, quantity }))];
    })
  );
}

const sameGoods = (a: ReturnedGoods, b: ReturnedGoods) =>
  a.length === b.length &&
  a.every((x) =>
    b.some((y) => y.item === x.item && Math.abs(y.quantity - x.quantity) < 1e-6)
  );

const IN_CASH = '(cash)';

/** How each of these returns was paid back: its methods, or IN_CASH. */
async function refundMethods(
  fyo: Fyo,
  names: string[]
): Promise<Map<string, Set<string>>> {
  const rows = (await fyo.db.getAllRaw('PaymentFor', {
    fields: ['parent', 'referenceName'],
    filters: { referenceName: ['in', names] },
  })) as { parent: string; referenceName: string }[];
  const payments = (await fyo.db.getAllRaw(ModelNameEnum.Payment, {
    fields: ['name', 'paymentMethod'],
    filters: { name: ['in', rows.map((r) => r.parent)], cancelled: false },
  })) as { name: string; paymentMethod?: string | null }[];
  const cash = new Set(
    (
      (await fyo.db.getAllRaw('PaymentMethod', {
        fields: ['name'],
        filters: { type: 'Cash' },
      })) as { name: string }[]
    ).map((m) => m.name)
  );
  const out = new Map<string, Set<string>>();
  for (const { parent, referenceName } of rows) {
    const p = payments.find((x) => x.name === parent);
    if (!p) continue;
    const method = p.paymentMethod ?? '';
    const own = out.get(referenceName) ?? new Set<string>();
    out.set(referenceName, own.add(cash.has(method) ? IN_CASH : method));
  }
  return out;
}

/**
 * v0.4.26 took what was right from what was paid back, not from what the
 * return gave, so where the sale still owed money it recorded too little. The
 * record has the return's total. (Where it recorded 0, `right` isn't known,
 * and no amount is said.)
 */
function tooMuchOf026(
  fyo: Fyo,
  before: unknown,
  r: PointsReturn,
  right: Money
): string {
  const docs = JSON.parse(String(before ?? '[]')) as {
    name?: string;
    grandTotal?: string | null;
  }[];
  const total = docs.find((d) => d.name === r.invoice)?.grandTotal;
  if (!total) return r.tooMuch;
  const over = fyo.pesa(total).abs().sub(right);
  const paid = fyo.pesa(r.paidBack);
  return moneyToString(over.lt(paid) ? over : paid);
}

/**
 * Issue 192: which discarded returns were made again since: a later till
 * return of the same sale, draft or posted, that takes back the same goods.
 * Each later return answers for one: one paid back the same way first. Paid
 * back otherwise it still counts (`otherWay`), as the goods are in the books and
 * making it once more would pay twice. A record of v0.4.26 doesn't have the
 * goods: then one of exactly the amount that was right, if the sale has one
 * item only. `gone` has every till's discards of these sales, oldest first, so
 * one return never answers for two tills. Another return of the sale doesn't
 * count, so the words still say "if it hasn't been made again".
 */
async function markMadeAgain(
  fyo: Fyo,
  gone: {
    r: PointsReturn;
    at: string;
    goods?: ReturnedGoods;
    right: Money;
  }[]
): Promise<void> {
  const over = gone.filter(({ r }) => r.overSale);
  if (!over.length) return;
  const later = (
    (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
      fields: ['name', 'returnAgainst', 'grandTotal', 'created', 'tillSession'],
      filters: {
        returnAgainst: [
          'in',
          [...new Set(over.map(({ r }) => r.returnAgainst))],
        ],
        cancelled: false,
      },
      orderBy: 'created',
      order: 'asc',
    })) as {
      name: string;
      returnAgainst: string;
      grandTotal: unknown;
      created: string;
      tillSession?: string | null;
    }[]
  ).filter((n) => n.tillSession);
  const goodsOf = await returnedGoods(fyo, [
    ...later.map((n) => n.name),
    ...over.map(({ r }) => r.returnAgainst),
  ]);
  const methodsOf = await refundMethods(
    fyo,
    later.map((n) => n.name)
  );
  const used = new Set<string>();
  for (const sameWay of [true, false])
    for (const { r, at, goods, right } of over) {
      if (r.madeAgain) continue;
      const ways = (r.outsideDrawer ?? []).map((o) => o.method);
      if (!ways.length || Number(r.inCash ?? 0) > 0) ways.push(IN_CASH);
      const made = later.find(
        (n) =>
          !used.has(n.name) &&
          (!sameWay || ways.some((w) => methodsOf.get(n.name)?.has(w))) &&
          n.returnAgainst === r.returnAgainst &&
          new Date(n.created) > new Date(at) &&
          (goods
            ? sameGoods(goods, goodsOf.get(n.name) ?? [])
            : goodsOf.get(r.returnAgainst)?.length === 1 &&
              fyo
                .pesa((n.grandTotal as string) ?? 0)
                .abs()
                .eq(right))
      );
      if (!made) continue;
      used.add(made.name);
      r.madeAgain = made.name;
      // Nothing paid back: a right one took it all off what the sale owed.
      if (!sameWay && methodsOf.has(made.name)) r.otherWay = true;
    }
}

/**
 * The returns of points sales discarded from a till session, from its
 * records. `stillCounted`: the batch whose figures are shown (`items`) was
 * asked for before the discard, so they still count the return.
 */
export async function discardedPointsReturns(
  fyo: Fyo,
  session: string,
  items: { name: string }[]
): Promise<(PointsReturn & { stillCounted?: true })[]> {
  const read = async (targetName?: string) =>
    (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
      fields: ['note', 'before', 'created', 'targetName'],
      filters: {
        targetType: ModelNameEnum.TillSession,
        kind: 'TillSaleDiscarded',
        ...(targetName ? { targetName } : {}),
      },
      orderBy: 'created',
      order: 'asc',
    })) as {
      note?: unknown;
      before?: unknown;
      created: string;
      targetName: string;
    }[];
  const parse = (records: Awaited<ReturnType<typeof read>>) =>
    records.flatMap((r) => {
      try {
        const note = JSON.parse(String(r.note ?? '{}')) as {
          pointsReturn?: PointsReturn & { goods?: ReturnedGoods };
        };
        if (!note.pointsReturn) return [];
        const { goods, ...own } = note.pointsReturn;
        const right = fyo.pesa(own.paidBack).sub(fyo.pesa(own.tooMuch));
        if (own.overSale && !goods && Number(own.tooMuch))
          own.tooMuch = tooMuchOf026(fyo, r.before, own, right);
        return [
          {
            r: own as PointsReturn & { stillCounted?: true },
            right,
            at: r.created,
            goods,
            session: r.targetName,
          },
        ];
      } catch {
        return [];
      }
    });
  let gone = parse(await read(session));
  if (gone.some(({ r }) => r.overSale)) {
    const sales = new Set(gone.map(({ r }) => r.returnAgainst));
    const all = parse(await read()).filter(({ r }) =>
      sales.has(r.returnAgainst)
    );
    await markMadeAgain(fyo, all);
    gone = all.filter((g) => g.session === session);
  }
  for (const { r } of gone)
    if (items.some((i) => i.name === r.invoice)) r.stillCounted = true;
  return gone.map(({ r }) => r);
}
