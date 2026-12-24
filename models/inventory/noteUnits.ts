/**
 * Issue 348: which units a supplier's debit note is for. It takes a bill's VAT
 * or discount off units that are gone only where a bill put one, and no other
 * note took it before. Read-only.
 */
import type { Fyo } from 'fyo';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { markAsPlaced, onlyPlaced } from './billInParts';
import { BillParts } from './billParts';
import type { UnitEvent } from './billParts';
import { goneSince, loweredByNotes } from './loweredByNotes';
import { PostedNotes } from './receiptBilling';
import type { NoteBackPart } from './receiptBilling';
import { issuedPlace, receiptEvents } from './receiptEvents';
import type { UnitsGone } from './receiptUnits';
import { valuationMethodOf } from './valuation';

const round = (n: number) => Math.round(n * 1e6) / 1e6;

/** What a posted note is for, of one item and batch. */
export interface NoteUnits {
  /** Still in stock when it posted: they keep their part. */
  noted: number;
  /** Gone: how many on each account (`issuedPlace`), and in goods made. */
  gone: number;
  issued: Map<string, number>;
  made: number;
  /** Its amounts don't say which units they were for. */
  unknown: boolean;
}

type Parts = NoteBackPart[];

/** Per `item\u0000batch`, the units of a posted note, from what it posted. */
export async function noteUnits(
  fyo: Fyo,
  name: string,
  read: PostedNotes
): Promise<Map<string, NoteUnits>> {
  const note = (await fyo.doc.getDoc(
    ModelNameEnum.PurchaseInvoice,
    name
  )) as Invoice;
  return unitsTold(await read.parts(note), (index) => {
    const line = note.items?.[index];
    return `${String(line?.item ?? '')}\u0000${(line?.batch as string) || ''}`;
  });
}

/** The same from the parts of a note's lines. */
export function unitsTold(
  read: Parts,
  keyOf: (index: number) => string
): Map<string, NoteUnits> {
  const out = new Map<string, NoteUnits>();
  const lines = new Map<number, Parts>();
  for (const p of read) lines.set(p.index, [...(lines.get(p.index) ?? []), p]);
  for (const [index, parts] of lines) {
    const key = keyOf(index);
    const at = out.get(key) ?? {
      noted: 0,
      gone: 0,
      issued: new Map<string, number>(),
      made: 0,
      unknown: false,
    };
    out.set(key, at);
    const [{ rated, extra }] = parts;
    // To the thousandth: amounts are rounded, units mostly aren't in parts.
    const unitsOf = (m: Money) => {
      const n = extra.isZero() ? 0 : (rated * m.float) / extra.float;
      const slack = rated / Math.max(1, Math.abs(extra.float)) + 1e-4;
      return Math.abs(n - Math.round(n)) < slack ? Math.round(n) : round(n);
    };
    at.gone = round(at.gone + rated);
    for (const p of parts) {
      at.noted = round(at.noted + (p.noted ?? 0));
      if (p.stockUnits) at.unknown = true;
      for (const x of p.issued ?? []) {
        const place = issuedPlace(x);
        at.issued.set(
          place,
          round((at.issued.get(place) ?? 0) + unitsOf(x.amount))
        );
      }
      for (const x of p.made ?? [])
        at.made = round(at.made + unitsOf(x.amount));
    }
  }
  for (const at of out.values()) {
    const told = [...at.issued.values()].reduce((a, n) => a + n, at.made);
    if (told > at.gone + 1e-3) at.unknown = true;
  }
  return out;
}

/** What a note that isn't posted yet takes off units gone. */
export class NoteFrom {
  private stories = new Map<string, Promise<BillParts | null>>();
  private since?: Promise<UnitsGone>;

  constructor(
    private readonly note: Invoice,
    private readonly receipt: string,
    /** Where the receipt's units went. */
    private readonly gone: UnitsGone,
    private readonly items: string[],
    /** The other notes. */
    private readonly others = new PostedNotes(note.fyo)
  ) {}

  /** `gone`, with only the units of `key` that this line of it is for. */
  async of(key: string, units: number): Promise<UnitsGone> {
    if (!this.stories.has(key)) this.stories.set(key, this.read(key));
    const story = await this.stories.get(key);
    const placed = story?.add({ kind: 'note', units });
    const found = [...(placed?.gone.values() ?? [])].reduce(
      (a, g) => a + g.units,
      0
    );
    if (placed && Math.abs(found - units) < 1e-3)
      return onlyPlaced(this.gone, key, placed);
    // It can't be told: as before, less what other notes took.
    this.stories.set(key, Promise.resolve(null));
    this.since ??= this.lessOthers();
    return this.since;
  }

  private async lessOthers(): Promise<UnitsGone> {
    const { fyo } = this.note;
    const lowered = await loweredByNotes(
      fyo,
      this.receipt,
      this.items,
      this.gone,
      this.note.name,
      this.others
    );
    if (!lowered) return this.gone;
    return { ...goneSince(this.gone, lowered), made: this.gone.made };
  }

  private async read(key: string): Promise<BillParts | null> {
    const { fyo } = this.note;
    const [item] = key.split('\u0000');
    const events: UnitEvent[] | undefined = (
      await receiptEvents(fyo, this.receipt, [item], {
        except: this.note.name,
        notes: true,
        read: this.others,
      })
    ).get(key);
    if (!events) return null;
    const stored = async (name: string) =>
      this.others.bill(
        (await fyo.doc.getDoc(ModelNameEnum.PurchaseInvoice, name)) as Invoice
      );
    if (!(await markAsPlaced(fyo, events, key, stored))) return null;
    return BillParts.of(valuationMethodOf(fyo), events).parts;
  }
}
