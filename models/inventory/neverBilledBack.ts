/**
 * Issue 346: goods that no bill was for go back to the supplier. They leave at
 * the receipt's price, which is what they stand at on goods received, not yet
 * invoiced. What they carry of a bill's VAT or discount is for units that
 * stay, so it goes to their places, by the rule for a bill (billParts.ts).
 *
 * Units that a debit note took off a bill while they were here go back before
 * them, with their part of it (issues 323, 348).
 *
 * As before where that can't be told: an outflow without its lots, an earlier
 * bill that isn't where the rule puts it, or a cancelled one whose VAT a sale
 * has kept.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { roundHalfAwayFromZero } from 'utils/currency';
import { storedCalendarDate } from 'utils/dates';
import { markAsPlaced, partsOf } from './billInParts';
import { BillParts, withoutThose } from './billParts';
import type { UnitEvent } from './billParts';
import { keptGoods } from './keptVat';
import { isBilledByLine, ReturnByLine } from './noteSwaps';
import type { NoteSwap } from './noteSwaps';
import type { RestAt } from './noteLines';
import { receivedNotBilledAccount } from './receiptDiscount';
import type { ReceiptDiscountPart } from './receiptDiscount';
import type { PostedNotes } from './receiptBilling';
import { receiptEvents, stockPlace } from './receiptEvents';
import { unitsGone } from './receiptUnits';
import type { UnitsGone } from './receiptUnits';
import {
  decimalsOf,
  parseLots,
  sourceOf,
  valuationMethodOf,
} from './valuation';
import type { UnitsAt } from './valuation';

const round = (n: number) => Math.round(n * 1e6) / 1e6;
const total = (list: number[]) => round(list.reduce((a, n) => a + n, 0));

interface Story {
  parts: BillParts;
  /** Units that came in, less those billed and those sent back before. */
  open: number;
  reopened: number;
  /** What the bills put on the goods, for each unit billed. */
  each: Money;
  /** Issue 337: first in, first out, billed on several lines (noteSwaps.ts). */
  byLine: boolean;
}

/**
 * Of these posted goods returns, those with units that no bill was for: only
 * they can have put a part of a bill on goods sold or used. Another row of a
 * return, such as one on 3389 when the company uses another since, isn't.
 */
export async function withNeverBilled(
  fyo: Fyo,
  names: string[]
): Promise<Set<string>> {
  if (!names.length) return new Set();
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['referenceName', 'lots'],
    filters: {
      referenceType: ModelNameEnum.PurchaseReceipt,
      referenceName: ['in', names],
    },
  })) as { referenceName: string; lots: string | null }[];
  return new Set(
    rows
      .filter((r) => (parseLots(r.lots) ?? []).some((l) => (l.never ?? 0) > 0))
      .map((r) => r.referenceName)
  );
}

/** A line of the goods return, and what its units are. */
interface SentLine {
  index: number;
  key: string;
  location: string;
  /** Units that a debit note took off their bill, which go first. */
  noted: number;
  /** Which those are; null where only their number is told. */
  at: UnitsAt[] | null;
  never: number;
  /** Issue 404: of `never`, those that a debit note took off their bill. */
  off?: number;
  billed: number;
  /** Issue 355: which the others are, by the price of their own line. */
  own?: RestAt & { price: string };
}

export class NeverBilled {
  private readonly stories = new Map<string, Promise<Story | null>>();
  private readonly lines = new Map<string, Promise<ReturnByLine | null>>();
  private gone?: Promise<UnitsGone>;

  constructor(
    private readonly doc: Doc,
    private readonly receipt: string,
    private readonly items: string[],
    private readonly notes: PostedNotes
  ) {}

  /**
   * Of `quantity` units of `key` (`item\u0000batch`), how many no bill was
   * for; 0 when they go back as before.
   */
  async of(key: string, quantity: number): Promise<number> {
    const story = await this.story(key);
    return story ? Math.max(0, Math.min(quantity, story.open)) : 0;
  }

  /** Issue 337: whether each unit has the part of its own line of the bill. */
  async isByLine(key: string): Promise<boolean> {
    return (await this.story(key))?.byLine ?? false;
  }

  /** Issue 337: which units go back for `noted` that debit notes named. */
  async notedAt(
    key: string,
    location: string,
    noted: number,
    price?: number
  ): Promise<UnitsAt[] | null> {
    if (!(noted > 0)) return null;
    const line = await this.byLine(key);
    return line?.notedAt(this.placeOf(location), noted, price) ?? null;
  }

  /** Issue 337: which units go back besides those that debit notes named. */
  async restAt(line: SentLine): Promise<RestAt | null> {
    const own = await this.byLine(line.key);
    const { at, never, billed } = line;
    const place = this.placeOf(line.location);
    return own?.restAt(place, at ?? [], never, billed) ?? null;
  }

  /** Issue 355: which units go back, by the price of the return's line. */
  async atPrice(
    line: Pick<SentLine, 'key' | 'location' | 'at'>,
    price: number,
    units: number
  ): Promise<RestAt | null> {
    const own = await this.byLine(line.key);
    const place = this.placeOf(line.location);
    return own?.atPrice(place, line.at ?? [], price, units) ?? null;
  }

  /** Issue 337: what changes for others: a debit note named their line. */
  async swaps(line: SentLine): Promise<NoteSwap[]> {
    const own = await this.byLine(line.key);
    return (await own?.send(line.index, this.eventsOf(line))) ?? [];
  }

  private async byLine(key: string): Promise<ReturnByLine | null> {
    if (!(await this.isByLine(key))) return null;
    const own =
      this.lines.get(key) ??
      ReturnByLine.of(this.doc, this.receipt, key, this.notes);
    this.lines.set(key, own);
    return own;
  }

  private placeOf(location: string): string {
    const own = sourceOf(ModelNameEnum.PurchaseReceipt, this.receipt);
    return stockPlace(location, own);
  }

  /** As receiptEvents.ts will read this line once it has posted. */
  private eventsOf(line: SentLine): UnitEvent[] {
    const from = {
      place: this.placeOf(line.location),
      day: storedCalendarDate(this.doc.date as Date) ?? undefined,
      apart: true,
      atOwn: true,
    };
    const { noted, billed, off = 0 } = line;
    const never = round(line.never - off);
    const at = line.at ? { at: line.at } : {};
    return [
      {
        kind: 'billedBack',
        units: noted,
        noted: true,
        ...(line.own ? { linePrice: line.own.price } : {}),
        ...at,
        ...from,
      },
      {
        kind: 'returned',
        units: never,
        ...(line.own
          ? {
              own: {
                at: withoutThose(line.own.never, line.at ?? []),
                price: line.own.price,
              },
            }
          : {}),
        ...from,
      },
      {
        kind: 'billedBack',
        units: billed,
        ...(line.own
          ? {
              price: line.own.price,
              at: withoutThose(line.own.billed, [
                ...(line.at ?? []),
                ...line.own.never,
              ]),
            }
          : {}),
        ...from,
      },
      // Last, and only so that this list says what receiptEvents.ts will: the
      // return's own lines go by `open` and `reopened`.
      ...(off ? [{ kind: 'returned' as const, units: off, ...from }] : []),
    ];
  }

  /** Units gone that a debit note took off their bill, and no bill is for. */
  async reopened(key: string): Promise<number> {
    return (await this.story(key))?.reopened ?? 0;
  }

  /**
   * Issue 404: units that a debit note took off their bill after they had gone,
   * and that haven't gone back or been billed since. At average cost others
   * can go back for them, from another receipt or brought back by a customer.
   * They leave at the receipt's price, as the note credited them, and before
   * those that a bill is for.
   */
  async offTheirBill(key: string): Promise<number> {
    const story = await this.story(key);
    if (!story) return 0;
    const { open, reopened } = story;
    return Math.max(0, round(round(open + reopened) - Math.max(0, open)));
  }

  /** They go back as before after all. */
  forget(key: string) {
    this.stories.set(key, Promise.resolve(null));
  }

  /** Issue 355: `line` goes back at its own price: counts it out. */
  async sendOwn(line: SentLine): Promise<void> {
    const story = await this.story(line.key);
    if (!story) return;
    for (const e of this.eventsOf(line)) story.parts.add(e);
    story.open = round(story.open - line.never);
  }

  /**
   * Takes them out of the story: where the part they carry goes. `carried`:
   * its value where the stock says it (first in, first out). Null when the
   * two disagree.
   */
  async send(
    line: SentLine & { carried: Money | null }
  ): Promise<{ carried: Money; parts: ReceiptDiscountPart[] } | null> {
    const { fyo } = this.doc;
    const story = (await this.story(line.key))!;
    const [, placed] = this.eventsOf(line).map((e) => story.parts.add(e));
    story.open = round(story.open - line.never);
    const units = placed
      ? total([
          ...[...placed.stock.values()].map((s) => s.units),
          ...[...placed.gone.values()].map((g) => g.units),
        ])
      : 0;
    const carried =
      line.carried ??
      roundHalfAwayFromZero(story.each.mul(String(units)), decimalsOf(fyo));
    if (!placed || carried.isZero())
      return carried.isZero() ? { carried, parts: [] } : null;
    this.gone ??= unitsGone(fyo, this.receipt, this.items);
    const parts = partsOf(
      fyo,
      this.receipt,
      {
        index: line.index,
        row: String(this.doc.name ?? ''),
        item: line.key.split('\u0000')[0],
        discount: carried.neg(),
      },
      placed,
      {
        key: line.key,
        asked: units,
        gone: await this.gone,
        fifo: valuationMethodOf(fyo) === 'FIFO',
        location: line.location,
      }
    );
    return { carried, parts };
  }

  private story(key: string): Promise<Story | null> {
    const own = this.stories.get(key) ?? this.read(key);
    this.stories.set(key, own);
    return own;
  }

  private async read(key: string): Promise<Story | null> {
    const { fyo } = this.doc;
    if (!receivedNotBilledAccount(fyo)) return null;
    const [item] = key.split('\u0000');
    const events = (
      await receiptEvents(fyo, this.receipt, [item], {
        except: this.doc.name,
        notes: true,
        read: this.notes,
        byLine: true,
      })
    ).get(key);
    const bills = (events ?? []).flatMap((e) =>
      e.kind === 'bill' && e.of ? [e.of] : []
    );
    if (!events || !bills.length) return null;
    const load = async (name: string) =>
      (await fyo.doc.getDoc(ModelNameEnum.PurchaseInvoice, name)) as Invoice;
    let all = fyo.pesa(0);
    for (const name of bills) {
      const bill = await load(name);
      if ((await keptGoods(bill, this.receipt)).has(key)) return null;
      for (const p of await this.notes.bill(bill))
        if (`${p.item}\u0000${p.batch}` === key)
          all = all.sub(p.discount).add(p.back);
    }
    // Issue 358: after goods went back at their own line's price, those left
    // aren't worth the receipt's average, whatever the bills put on them.
    const isPriced = events.some((e) => e.kind === 'returned' && e.own);
    if (all.isZero() && !isPriced) return null;
    const stored = async (name: string) => this.notes.bill(await load(name));
    if (!(await markAsPlaced(fyo, events, key, stored))) return null;
    const { parts } = BillParts.of(valuationMethodOf(fyo), events);
    const sum = (kind: UnitEvent['kind']) =>
      total(events.filter((e) => e.kind === kind).map((e) => e.units));
    const again = events.reduce(
      (a, e) => a + (e.kind === 'bill' ? e.again ?? 0 : 0),
      0
    );
    return {
      parts,
      open: round(sum('in') - sum('returned') - sum('bill') + again),
      reopened: round(sum('note') - again),
      // None is billed where the bills were for goods that had gone back.
      each: all.div(String(sum('bill') || 1)),
      byLine:
        valuationMethodOf(fyo) === 'FIFO' &&
        (await isBilledByLine(fyo, key, events)),
    };
  }
}

/**
 * At average cost what is for the units that stay at the goods' own place
 * simply doesn't leave with them: the rest of the parts, and what they leave
 * with on top of the receipt's price.
 */
export function lessItsPlace(
  { carried, parts }: { carried: Money; parts: ReceiptDiscountPart[] },
  location: string
): { leaves: Money; parts: ReceiptDiscountPart[] } {
  let leaves = carried;
  const zero = carried.sub(carried);
  const others = parts.map((p) => {
    if (p.lot || p.location !== location || p.inStock.isZero()) return p;
    leaves = leaves.add(p.inStock);
    const discount = p.discount.sub(p.inStock);
    return { ...p, discount, inStock: zero, left: 0, placed: undefined };
  });
  return { leaves, parts: others.filter((p) => !p.discount.isZero()) };
}
