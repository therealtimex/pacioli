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
import {
  billedLinesOf,
  billedOf,
  PostedNotes,
  postedAt,
} from './receiptBilling';
import { receivedNotBilledAccount } from './receiptDiscount';
import { issuedOf, movementsOf } from './receiptUnits';
import type { IssuedTo } from './receiptUnits';
import { MovementTypeEnum } from './types';
import { noteUnits } from './noteUnits';
import { returnedShipments } from './returnedGoods';
import { decimalsOf, sourceOf, valuedEntries } from './valuation';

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

/** A bill with several lines for the same goods. */
const isByLine = (e: UnitEvent) => e.kind === 'bill' && Boolean(e.lines);

/**
 * Per `item\u0000batch` of `receipt`, its units' events. Not in it when they
 * can't be told: an outflow without its lots, a debit note whose amounts don't
 * say its units, or without `notes` any debit note of these goods. `except`:
 * the document that asks; `toDate`: only what is dated so far.
 */
export async function receiptEvents(
  fyo: Fyo,
  receipt: string,
  items: string[],
  opts: {
    except?: string;
    toDate?: string;
    /** Issue 348: with its debit notes, instead of not telling. */
    notes?: boolean;
    /** What the caller read of them already. */
    read?: PostedNotes;
    /** Issue 337: for noteLines.ts, which needs every note. */
    byLine?: boolean;
    /** Issue 358: for linePrices.ts: goods returns with the units they name. */
    byPrice?: boolean;
  } = {}
): Promise<Map<string, UnitEvent[]>> {
  const account = receivedNotBilledAccount(fyo);
  const out = new Map<string, UnitEvent[]>();
  if (!account) return out;
  const own = sourceOf(ModelNameEnum.PurchaseReceipt, receipt);
  const standing = { submitted: true, cancelled: false };
  const type = ModelNameEnum.PurchaseInvoice;
  const unknown = new Set<string>();
  const read = opts.read ?? new PostedNotes(fyo);
  const days = new Map<string, string>();
  const rates = new Map<string, number>();
  const bills = (
    (await fyo.db.getAllRaw(type, {
      fields: ['name', 'returnAgainst', 'date', 'exchangeRate'],
      filters: { backReference: receipt, ...standing },
    })) as {
      name: string;
      returnAgainst: string | null;
      date: string;
      exchangeRate: number | null;
    }[]
  )
    .filter(
      (b) =>
        !b.returnAgainst &&
        b.name !== opts.except &&
        !(opts.toDate && dayOf(b.date) > opts.toDate)
    )
    .map((b) => {
      days.set(b.name, dayOf(b.date));
      rates.set(b.name, Number(b.exchangeRate) || 1);
      return b.name;
    });
  const notes: string[] = [];
  if (bills.length) {
    const found = (await fyo.db.getAllRaw(type, {
      fields: ['name', 'date'],
      filters: { returnAgainst: ['in', bills], ...standing },
    })) as { name: string; date: string }[];
    if (opts.notes || opts.byPrice)
      notes.push(
        ...found
          .filter(
            (n) =>
              n.name !== opts.except &&
              !(opts.toDate && dayOf(n.date) > opts.toDate)
          )
          .map((n) => (days.set(n.name, dayOf(n.date)), n.name))
      );
    for (const n of opts.notes || opts.byPrice ? [] : found)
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
  const times = await postedAt(fyo, [...bills, ...notes]);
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
  /** Issue 348: gone, and off their bill by a debit note. */
  const reopened = new Map<string, number>();
  const carried = new Map<string, { place: string; units: number }[]>();
  const add = (m: Map<string, number>, k: string, n: number) =>
    m.set(k, round((m.get(k) ?? 0) + n));
  const priced = new Set<string>();
  const tell = (key: string, e: UnitEvent) => {
    out.set(key, [...(out.get(key) ?? []), e]);
  };

  for (const name of bills)
    steps.push({
      at: times.get(name) ?? '',
      run: async () => {
        for (const [key, all] of await billedLinesOf(fyo, name, account)) {
          if (!out.has(key)) continue;
          const units = all.reduce((a, l) => a + l.units, 0);
          const each = all.map(({ row, units, rate }) => ({
            row,
            units,
            price: rate * rates.get(name)!,
          }));
          // Issue 358: after goods went back at their own line's price, one
          // line isn't for units at the receipt's average price either.
          const isOne = all.length === 1 && !priced.has(key);
          const lines = isOne ? {} : { lines: each };
          const day = days.get(name);
          if (!notes.length) {
            tell(key, { kind: 'bill', units, of: name, day, ...lines });
            add(open, key, -units);
            continue;
          }
          // As receiptBilling.billUnits: those without a part of a bill first.
          const never = Math.min(units, Math.max(0, open.get(key) ?? 0));
          const again = Math.min(units - never, reopened.get(key) ?? 0);
          add(open, key, -never);
          add(reopened, key, -again);
          const placed = {
            units: never + again,
            asked: units,
            again,
            ...lines,
          };
          tell(key, { kind: 'bill', ...placed, of: name, day });
        }
      },
    });
  for (const name of notes)
    steps.push({
      at: times.get(name) ?? '',
      run: async () => {
        if (opts.byPrice) {
          for (const [key, units] of await billedOf(fyo, name, account))
            tell(key, { kind: 'note', units, of: name });
          return;
        }
        const told = await noteUnits(fyo, name, read);
        // Of a bill that put nothing on the goods, it posted nothing there.
        // Nor for goods that had all gone back: that is known by line only.
        for (const [key] of await billedOf(fyo, name, account))
          if (told.has(key)) continue;
          else if (opts.byLine && out.get(key)?.some(isByLine))
            tell(key, {
              kind: 'note',
              units: 0,
              of: name,
              day: days.get(name),
            });
          else unknown.add(key);
        for (const [key, n] of told) {
          if (n.unknown) unknown.add(key);
          const { gone: units, issued, made } = n;
          tell(key, {
            kind: 'note',
            units,
            of: name,
            posted: { issued, made },
            day: days.get(name),
          });
          add(reopened, key, units);
        }
      },
    });
  // Issue 358: a line's value is rounded once, so two lines of one price can
  // come out a little apart per unit. They have the first one's.
  const least = 10 ** -decimalsOf(fyo);
  const came = new Map<string, { price: number; units: number }[]>();
  const priceOf = (key: string, value: number, units: number) => {
    const price = value / units;
    const its = came.get(key) ?? [];
    came.set(key, its);
    const same = its.find(
      (x) =>
        Math.abs(x.price - price) < 0.49 * least * (1 / x.units + 1 / units)
    );
    if (!same) its.push({ price, units });
    return same?.price ?? price;
  };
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
          price: priceOf(key, e.value.float, e.quantity),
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
        if (opts.byPrice) {
          const its = e.lots?.find((l) => l.own);
          const units = its && { at: its.rest ?? [], ...its.own };
          tell(key, {
            kind: 'returned',
            place: at(own),
            units: -e.quantity,
            of: e.referenceName,
            cost: -e.value.float,
            ...(units ? { own: units, atOwn: true } : {}),
          });
          add(held, id(own), e.quantity);
          return;
        }
        // Those a note took off come first, with their part (issue 323).
        const noted = notes.length
          ? (e.lots ?? []).reduce((a, l) => a + (l.noted ?? 0), 0)
          : 0;
        const never = Math.min(
          round(Math.max(0, -e.quantity - noted)),
          Math.max(0, open.get(key) ?? 0)
        );
        const billed = round(-e.quantity - noted - never);
        const marked = e.lots?.some((l) => l.never !== undefined);
        // Issue 358: at its own line's price, with the units it names.
        const itsPart = e.lots?.find((l) => l.own);
        if (itsPart) priced.add(key);
        const isOne = !noted && !(never && billed);
        const itsUnits = isOne && itsPart?.rest;
        const from = {
          place: at(own),
          day: e.date,
          apart: marked || named.has(id(own)),
          // Not marked: at the receipt's average price (valuation.ts).
          atOwn: marked || !!itsPart,
        };
        const old = !marked;
        const of = e.referenceName;
        const its = e.lots?.find((l) => l.at)?.at;
        tell(key, {
          kind: 'billedBack',
          units: noted,
          noted: true,
          ...(its ? { at: its } : {}),
          ...from,
        });
        tell(key, {
          kind: 'returned',
          units: never,
          old,
          of,
          ...(itsUnits ? { own: { at: itsUnits, ...itsPart.own } } : {}),
          ...from,
        });
        tell(key, {
          kind: 'billedBack',
          units: billed,
          ...(itsUnits ? { at: itsUnits } : {}),
          ...from,
        });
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
