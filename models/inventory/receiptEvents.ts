/**
 * Issue 346: what happened to the units of a receipt, from the books, for the
 * rule in billParts.ts: in the order it was posted, as a bill's part is worked
 * out from what is entered then, not from the documents' dates. Followed
 * through the lots each outflow recorded, as receiptUnits.ts does.
 *
 * The bills count by their documents, not by their stock entries: one whose
 * VAT is as much as its discount has none. Read-only.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { storedCalendarDate } from 'utils/dates';
import { madePlace, SOLD } from './billParts';
import type { UnitEvent } from './billParts';
import { billedOf, postedAt } from './receiptBilling';
import { receivedNotBilledAccount } from './receiptDiscount';
import { issuedOf, movementsOf } from './receiptUnits';
import type { IssuedTo } from './receiptUnits';
import { MovementTypeEnum } from './types';
import { returnedShipments } from './returnedGoods';
import { sourceOf, valuedEntries } from './valuation';

const round = (n: number) => Math.round(n * 1e6) / 1e6;
const dayOf = (date: unknown) =>
  storedCalendarDate(date as Date | string) ?? String(date ?? '').slice(0, 10);

/** Units in stock: a location, and the lot they are in there. */
export const stockPlace = (location: string, lot: string) =>
  JSON.stringify(['stock', location, lot]);
export const stockPlaceOf = (place: string) => {
  const [, location, lot] = JSON.parse(place) as string[];
  return { location, lot };
};
/** The units one document took out of a lot. */
export const outOf = (document: string, place: string) =>
  JSON.stringify([document, place]);
/** Units issued to an account. */
export const issuedPlace = (to: IssuedTo) =>
  JSON.stringify(['issued', to.account, to.costCenter, to.project]);

/**
 * Per `item\u0000batch` of `receipt`, its units' events. Not in it when they
 * can't be told: an outflow without its lots, or a debit note of these goods
 * (issue 343 refuses a bill in parts beside one). `except`: the document that asks; `toDate`: only
 * what is dated so far.
 */
export async function receiptEvents(
  fyo: Fyo,
  receipt: string,
  items: string[],
  opts: { except?: string; toDate?: string } = {}
): Promise<Map<string, UnitEvent[]>> {
  const account = receivedNotBilledAccount(fyo);
  const out = new Map<string, UnitEvent[]>();
  if (!account) return out;
  const own = sourceOf(ModelNameEnum.PurchaseReceipt, receipt);
  const standing = { submitted: true, cancelled: false };
  const type = ModelNameEnum.PurchaseInvoice;
  const unknown = new Set<string>();
  const days = new Map<string, string>();
  const bills = (
    (await fyo.db.getAllRaw(type, {
      fields: ['name', 'returnAgainst', 'date'],
      filters: { backReference: receipt, ...standing },
    })) as { name: string; returnAgainst: string | null; date: string }[]
  )
    .filter(
      (b) =>
        !b.returnAgainst &&
        b.name !== opts.except &&
        !(opts.toDate && dayOf(b.date) > opts.toDate)
    )
    .map((b) => (days.set(b.name, dayOf(b.date)), b.name));
  if (bills.length) {
    const notes = (await fyo.db.getAllRaw(type, {
      fields: ['name'],
      filters: { returnAgainst: ['in', bills], ...standing },
    })) as { name: string }[];
    for (const n of notes)
      for (const [key] of await billedOf(fyo, n.name, account))
        unknown.add(key);
  }

  const all = (await valuedEntries(fyo, opts.toDate, items)).filter(
    (e) => e.referenceName !== opts.except
  );
  const entries = all.filter((e) => e.quantity);
  const movements = await movementsOf(fyo, [
    ...new Set(
      entries
        .filter((e) => e.referenceType === ModelNameEnum.StockMovement)
        .map((e) => e.referenceName)
    ),
  ]);
  const times = await postedAt(fyo, bills);
  const returns = await returnedShipments(fyo);
  const steps: { at: string; run: () => void | Promise<void> }[] = [];
  /** Places where a bill's entry says which units it is for. */
  const named = new Set<string>();
  for (const e of all)
    for (const l of e.quantity ? [] : e.lots ?? [])
      if (l.at)
        steps.push({
          at: e.created,
          run: () => {
            const place = stockPlace(e.location, l.source);
            named.add(`${e.item}\u0000${e.batch}\u0000${place}`);
          },
        });

  /** Units in stock by place, sold by place, and billed so far. */
  const held = new Map<string, number>();
  const sold = new Map<string, number>();
  const open = new Map<string, number>();
  const carried = new Map<string, { place: string; units: number }[]>();
  const add = (m: Map<string, number>, k: string, n: number) =>
    m.set(k, round((m.get(k) ?? 0) + n));
  const tell = (key: string, e: UnitEvent) => {
    out.set(key, [...(out.get(key) ?? []), e]);
  };

  for (const name of bills)
    steps.push({
      at: times.get(name) ?? '',
      run: async () => {
        for (const [key, units] of await billedOf(fyo, name, account)) {
          if (!out.has(key)) continue;
          const day = days.get(name);
          tell(key, { kind: 'bill', units, of: name, day });
          add(open, key, -units);
        }
      },
    });
  for (const e of entries) {
    const key = `${e.item}\u0000${e.batch}`;
    const at = (lot: string) => stockPlace(e.location, lot);
    const id = (lot: string) => `${key}\u0000${at(lot)}`;
    const movement =
      e.referenceType === ModelNameEnum.StockMovement
        ? movements.get(e.referenceName)
        : undefined;
    const comesIn = () => {
      if (sourceOf(e.referenceType, e.referenceName) === own) {
        tell(key, {
          kind: 'in',
          place: at(own),
          units: e.quantity,
          day: e.date,
        });
        add(held, id(own), e.quantity);
        add(open, key, e.quantity);
      } else if (e.referenceType === ModelNameEnum.Shipment) {
        for (const l of e.lots ?? []) {
          const by = outOf(returns.get(e.referenceName) ?? '', at(l.source));
          const units = Math.min(l.quantity, sold.get(key + by) ?? 0);
          if (!(units > 0)) continue;
          tell(key, {
            kind: 'back',
            place: at(l.source),
            units,
            from: SOLD,
            by,
            with: sourceOf(e.referenceType, e.referenceName),
            day: e.date,
          });
          add(sold, key + by, -units);
          add(held, id(l.source), units);
        }
      } else if (movement) {
        const lot = sourceOf(ModelNameEnum.StockMovement, e.referenceName);
        let left = e.quantity;
        for (const c of carried.get(`${e.referenceName}\u0000${key}`) ?? []) {
          const units = Math.min(left, c.units);
          if (!(units > 0)) continue;
          tell(key, {
            kind: 'move',
            place: c.place,
            units,
            to: at(lot),
            day: e.date,
          });
          add(held, id(lot), units);
          c.units = round(c.units - units);
          left = round(left - units);
        }
      }
    };
    const goesOut = () => {
      if (e.lot) {
        // A return to the supplier: units without a bill first.
        if (sourceOf(ModelNameEnum.PurchaseReceipt, e.lot) !== own) return;
        const never = Math.min(-e.quantity, Math.max(0, open.get(key) ?? 0));
        const billed = round(-e.quantity - never);
        const marked = e.lots?.some((l) => l.never !== undefined);
        const from = {
          place: at(own),
          day: e.date,
          apart: marked || named.has(id(own)),
        };
        const old = !marked;
        const of = e.referenceName;
        tell(key, { kind: 'returned', units: never, old, of, ...from });
        tell(key, { kind: 'billedBack', units: billed, ...from });
        add(held, id(own), e.quantity);
        add(open, key, -never);
        return;
      }
      // Before its lots were recorded: it may have been these units.
      if (
        !e.lots?.length &&
        [...held].some(([k, n]) => n > 0 && k.startsWith(`${key}\u0000`))
      )
        unknown.add(key);
      for (const l of e.lots ?? []) {
        const units = Math.min(l.quantity, held.get(id(l.source)) ?? 0);
        if (!(units > 0)) continue;
        const place = at(l.source);
        add(held, id(l.source), -units);
        if (movement?.type === MovementTypeEnum.MaterialTransfer) {
          const k = `${e.referenceName}\u0000${key}`;
          carried.set(k, [...(carried.get(k) ?? []), { place, units }]);
          continue;
        }
        if (e.referenceType === ModelNameEnum.Shipment)
          add(sold, key + outOf(e.referenceName, place), units);
        let to = SOLD;
        if (movement?.type === MovementTypeEnum.MaterialIssue) {
          const went = issuedOf(movement, e);
          if (went.account)
            to = issuedPlace({ ...went, account: went.account });
        } else if (movement) to = madePlace(e.referenceName);
        const by = outOf(e.referenceName, place);
        tell(key, { kind: 'out', place, units, to, by, day: e.date });
      }
    };
    steps.push({ at: e.created, run: e.quantity > 0 ? comesIn : goesOut });
  }
  // In the order they posted; the rows of one document as the books have them.
  steps.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  for (const s of steps) await s.run();
  for (const key of unknown) out.delete(key);
  return out;
}
