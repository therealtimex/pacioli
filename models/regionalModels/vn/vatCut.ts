/**
 * Pacioli (#258, task vt1): the end of Vietnam's 8 % VAT rate.
 *
 * - `vatCutOn`: whether a day is in the cut: the shipped dates
 *   (regional/vnVatCut.ts), or an extension the owner recorded with its legal
 *   basis (TaxFilingChoice `vatCutEnd`, append-only; the latest row is in
 *   force and holds them all). A cut can start again after a gap, as it did
 *   on 01/07/2023, so these are spans, not one last day.
 * - `vatCutFor`: the one rule for the day that decides a document's rate. Its
 *   own date first: in the cut, nothing else is asked, so a shipment or a
 *   stated day can only keep 8 %, never take it away. After it, a sale goes by
 *   the day its goods were delivered (its shipment's, else a stated one); a
 *   bill by the supplier's invoice date alone.
 * - `vatCutReading`: an invoice's lines on the pack's 8 % template, dated
 *   outside the cut.
 *
 * A stated day is kept in the line's description (`withDeliveredOn`): signed
 * with the approval, kept when posted, and seen by the buyer. No field of its
 * own, so no schema change.
 *
 * A preview: which day decides waits for an accountant. Read-only: nothing
 * here changes, refuses or posts anything. Returns keep the original's rate
 * and are never judged. Nor is a day before the first cut Pacioli knows:
 * there were earlier ones.
 */
import type { Fyo } from 'fyo';
import { DateTime } from 'luxon';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { TAX_FILING_CHOICE } from 'models/taxFilingChoices';
import { ModelNameEnum } from 'models/types';
import {
  fixedAssetVatTemplateName,
  parseVatTemplateName,
  vatTemplateName,
} from 'regional/vn';
import {
  VN_VAT_CUT,
  VN_VAT_CUT_CATEGORY,
  VN_VAT_USUAL_CATEGORY,
} from 'regional/vnVatCut';
import {
  isCalendarDateString,
  storedCalendarDate,
  toCalendarDate,
} from 'utils/dates';
import { outputVatTaxes, paidAnotherWay, saleDay } from './deliveryDay';
import type { SaleDay } from './deliveryDay';

export const VAT_CUT_END_CHOICE = 'vatCutEnd';

/** Days on which the 8 % rate applies, both included, and the legal text. */
export interface VatCutSpan {
  from: string;
  through: string;
  basis: string;
}

export interface VatCutDay extends VatCutSpan {
  inForce: boolean;
  /**
   * The day is after a cut and in none. `from`, `through` and `basis` are
   * then the last one's before it. Before the first cut: neither.
   */
  ended: boolean;
}

const SHIPPED: VatCutSpan = {
  from: VN_VAT_CUT.from,
  through: VN_VAT_CUT.through,
  basis: VN_VAT_CUT.basis,
};

/** YYYY-MM-DD, and a day there is (never 2026-02-31). */
const isDay = (v: unknown): v is string =>
  isCalendarDateString(v) && DateTime.fromISO(v).isValid;

/** One recorded extension, or null when it can't be read as one. */
function spanOf(v: unknown): VatCutSpan | null {
  if (!v || typeof v !== 'object') return null;
  const { from, through, basis } = v as Record<string, unknown>;
  return isDay(from) &&
    isDay(through) &&
    from > SHIPPED.from &&
    through >= from &&
    typeof basis === 'string' &&
    basis.trim()
    ? { from, through, basis }
    : null;
}

/**
 * The extensions the owner recorded, oldest first; none, or unreadable: [].
 * `asOf` (epoch ms): as they stood then.
 */
export async function recordedVatCuts(
  fyo: Fyo,
  asOf = Infinity
): Promise<VatCutSpan[]> {
  if (!isVietnamCompany(fyo) || !fyo.schemaMap[TAX_FILING_CHOICE]) return [];
  const rows = (
    (await fyo.db.getAllRaw(TAX_FILING_CHOICE, {
      fields: ['name', 'value', 'created'],
      filters: { choice: VAT_CUT_END_CHOICE },
    })) as { name: unknown; value: unknown; created: string }[]
  ).filter((r) => new Date(r.created).getTime() <= asOf);
  // Append-only with autoincrement names: the highest is the latest.
  const last = rows.sort((a, b) => Number(a.name) - Number(b.name)).pop();
  if (!last?.value) return [];
  try {
    const list = JSON.parse(String(last.value)) as unknown;
    return (Array.isArray(list) ? list : [])
      .map(spanOf)
      .filter((x): x is VatCutSpan => x !== null)
      .sort((a, b) => (a.from < b.from ? -1 : 1));
  } catch {
    return [];
  }
}

/** Every span this company has: the shipped one, then those recorded. */
export async function vatCutSpans(
  fyo: Fyo,
  asOf = Infinity
): Promise<VatCutSpan[]> {
  return [SHIPPED, ...(await recordedVatCuts(fyo, asOf))];
}

/** `day` (YYYY-MM-DD) among the spans. */
export function vatCutDay(spans: VatCutSpan[], day: string): VatCutDay {
  const hit = spans.find((x) => day >= x.from && day <= x.through);
  // Not in one: the one that ended last before the day, else the first.
  const past = spans
    .filter((x) => x.through < day)
    .sort((a, b) => (a.through < b.through ? -1 : 1))
    .pop();
  return {
    ...(hit ?? past ?? spans[0]),
    inForce: Boolean(hit),
    ended: !hit && Boolean(past),
  };
}

/** The cut on `day`, for this company. */
export async function vatCutOn(fyo: Fyo, day: string): Promise<VatCutDay> {
  return vatCutDay(await vatCutSpans(fyo), day);
}

export interface VatRateInput {
  side: 'sales' | 'purchase';
  /** The invoice's date; for a bill, the supplier's invoice date. */
  invoiceDate: string;
  shipmentDate?: string | null;
  deliveredOn?: string | null;
}

export interface VatRateDay extends VatCutDay {
  /** The day that decides. */
  day: string;
  /** What `day` is the date of. */
  of: 'shipment' | 'stated' | 'invoice';
}

/** The day that decides the rate, and the cut on it (the rule above). */
export function vatRateDay(
  spans: VatCutSpan[],
  { side, invoiceDate, shipmentDate, deliveredOn }: VatRateInput
): VatRateDay {
  const own = vatCutDay(spans, invoiceDate);
  const at =
    side === 'sales' && own.ended
      ? shipmentDate
        ? { day: shipmentDate, of: 'shipment' as const }
        : deliveredOn
        ? { day: deliveredOn, of: 'stated' as const }
        : null
      : null;
  return at
    ? { ...vatCutDay(spans, at.day), ...at }
    : { ...own, day: invoiceDate, of: 'invoice' };
}

/** The same, for this company. */
export async function vatCutFor(
  fyo: Fyo,
  input: VatRateInput
): Promise<VatRateDay> {
  return vatRateDay(await vatCutSpans(fyo), input);
}

const DELIVERED =
  /\s*\(Đã giao, hoàn thành ngày (\d{2})\/(\d{2})\/(\d{4})\)\s*$/;

/** A description without its delivery day. */
export const withoutDeliveredOn = (description: unknown): string =>
  String(description ?? '')
    .normalize('NFC')
    .replace(DELIVERED, '');

/** A description ending with the day its goods or service were delivered. */
export function withDeliveredOn(description: unknown, day: string): string {
  const [y, m, d] = day.split('-');
  return `${withoutDeliveredOn(
    description
  )} (Đã giao, hoàn thành ngày ${d}/${m}/${y})`.trim();
}

/** The delivery day a description ends with, or null. */
export function deliveredOnOf(description: unknown): string | null {
  const m = DELIVERED.exec(String(description ?? '').normalize('NFC'));
  const day = m && `${m[3]}-${m[2]}-${m[1]}`;
  return isDay(day) ? day : null;
}

/** Whether a tax is the pack's own template of the cut. */
export const isVatCutTemplate = (tax: unknown): boolean =>
  typeof tax === 'string' &&
  parseVatTemplateName(tax)?.category === VN_VAT_CUT_CATEGORY;

/** The usual rate's template of the same side: VAT-8-OUT → VAT-10-OUT. */
export function usualTemplate(tax: string): string | null {
  const parsed = parseVatTemplateName(tax);
  if (!parsed) return null;
  return parsed.fixedAssets
    ? fixedAssetVatTemplateName(VN_VAT_USUAL_CATEGORY)
    : vatTemplateName(VN_VAT_USUAL_CATEGORY, parsed.side);
}

/** An invoice's own day: a bill's is the supplier's invoice date, if given. */
export function vatInvoiceDate(doc: Doc): string {
  const own = toCalendarDate(doc.date as Date | string | null) ?? '';
  if (doc.schemaName !== ModelNameEnum.PurchaseInvoice) return own;
  return toCalendarDate(doc.invoiceDate as Date | string | null) || own;
}

type Row = Record<string, unknown>;

/** Whether `a` was drafted before `b`; in one instant, by their numbers. */
function draftedBefore(a: Row, b: Row): boolean {
  const at = (r: Row) => new Date(r.created as string).getTime();
  if (at(a) !== at(b)) return at(a) < at(b);
  const [x, y] = [String(a.name), String(b.name)];
  return x.length !== y.length ? x.length < y.length : x < y;
}

/**
 * The days a line's goods left on posted shipments, or came on posted
 * receipts for a bill; null: not shown.
 */
export interface ShipmentDays {
  /** The first unit this invoice bills. */
  first: string | null;
  /** The last one, so the whole line: the day that decides its rate. */
  last: string | null;
  /** How many of this invoice's units had left by the end of a day. */
  leftBy: (day: string) => number;
  /** The day on which the last of those left; null when none had. */
  lastBy: (day: string) => string | null;
}

const NOT_SHIPPED: ShipmentDays = {
  first: null,
  last: null,
  leftBy: () => 0,
  lastBy: () => null,
};

/** The documents that move and bill an order line's goods, by side. */
const MOVES = {
  sales: {
    transfer: ModelNameEnum.Shipment,
    transferItem: ModelNameEnum.ShipmentItem,
    invoice: ModelNameEnum.SalesInvoice,
    invoiceItem: ModelNameEnum.SalesInvoiceItem,
  },
  purchase: {
    transfer: ModelNameEnum.PurchaseReceipt,
    transferItem: ModelNameEnum.PurchaseReceiptItem,
    invoice: ModelNameEnum.PurchaseInvoice,
    invoiceItem: ModelNameEnum.PurchaseInvoiceItem,
  },
} as const;
type MoveSide = keyof typeof MOVES;

const moveSideOf = (invoice: Doc): MoveSide =>
  invoice.schemaName === ModelNameEnum.PurchaseInvoice ? 'purchase' : 'sales';

/** An order line's shipments (receipts) and invoices, as they stand now. */
async function orderLineMoves(
  fyo: Fyo,
  orderItem: string,
  side: MoveSide = 'sales'
) {
  const of = MOVES[side];
  const shipped = (await fyo.db.getAllRaw(of.transferItem, {
    fields: ['parent', 'quantity'],
    filters: { orderItem },
  })) as Row[];
  const posted = new Map(
    (
      (await fyo.db.getAllRaw(of.transfer, {
        fields: ['name', 'date', 'returnAgainst'],
        filters: {
          name: ['in', [...new Set(shipped.map((r) => String(r.parent)))]],
          submitted: true,
          cancelled: false,
        },
      })) as Row[]
    ).map((r) => [
      String(r.name),
      {
        name: String(r.name),
        day: storedCalendarDate(r.date as string) ?? '',
        // A return: the shipment whose goods came back.
        returns: String(r.returnAgainst ?? ''),
      },
    ])
  );
  const moves = shipped
    .filter((r) => posted.has(String(r.parent)))
    .map((r) => ({
      ...posted.get(String(r.parent))!,
      quantity: Number(r.quantity),
    }));
  const billed = (await fyo.db.getAllRaw(of.invoiceItem, {
    fields: ['parent', 'quantity', 'tax', 'description'],
    filters: { orderItem },
  })) as Row[];
  // Not cancelled, and whether posted.
  const live = new Map(
    (
      (await fyo.db.getAllRaw(of.invoice, {
        fields: [
          'name',
          'submitted',
          'returnAgainst',
          'backReference',
          'created',
          'date',
        ],
        filters: {
          name: ['in', [...new Set(billed.map((r) => String(r.parent)))]],
          cancelled: false,
        },
      })) as Row[]
    ).map((r) => [String(r.name), r])
  );
  return {
    out: moves
      .filter((m) => m.quantity > 0)
      .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0)),
    back: moves
      .filter((m) => m.quantity < 0)
      .map((m) => ({
        quantity: -m.quantity,
        of: m.returns,
        /** The day they had left; null: not known. */
        left: posted.get(m.returns)?.day ?? null,
      })),
    billed,
    live,
  };
}

/**
 * The days an order line's goods, as far as this invoice bills them, were
 * delivered: the posted shipments in order of date, taken by what the line's
 * invoices bill, this one last. Null where the shipments don't cover them.
 */
async function orderLineShipped(
  fyo: Fyo,
  invoice: Doc,
  orderItem: string,
  quantity: number
): Promise<ShipmentDays> {
  const moves = await orderLineMoves(fyo, orderItem, moveSideOf(invoice));
  const { out, billed, live } = moves;
  if (!out.length) return NOT_SHIPPED;
  const self = String(invoice.name ?? '');
  // Those drafted before this one, all of them for one not saved yet: a later
  // draft must not move an earlier one onto goods shipped later (issue 264).
  // So each shipped unit is one invoice's, whatever is drafted afterwards.
  const mine = live.get(self);
  const earlier = (name: string) => {
    const r = live.get(name);
    if (!r || name === self) return false;
    return !mine || draftedBefore(r, mine);
  };
  // Net of the posted credit notes, each with the invoice it credits: goods
  // credited and sent back would otherwise use up what was shipped twice
  // (here and in `back`). A credit note still a draft takes nothing off: it
  // may never be posted.
  let elsewhere = 0;
  let credited = 0;
  for (const r of billed) {
    const name = String(r.parent);
    const quantity = Number(r.quantity);
    if (quantity > 0) {
      if (earlier(name)) elsewhere += quantity;
      continue;
    }
    const note = live.get(name);
    if (!note || !Number(note.submitted)) continue;
    const of = String(note.returnAgainst ?? '');
    if (of && of === self) credited -= quantity;
    else if (!of || !live.has(of) || earlier(of)) elsewhere += quantity;
  }
  elsewhere = Math.max(0, elsewhere);
  // Goods that came back were not delivered: they use up what was shipped,
  // except those this invoice's own credit notes took back.
  const returned = moves.back.reduce((sum, r) => sum + r.quantity, 0);
  const back = Math.max(0, returned - credited);
  /** The day the line's `n`th unit on this invoice left. */
  const dayOf = (n: number) => {
    let need = n + back + elsewhere;
    for (const s of out) {
      need -= s.quantity;
      if (need <= 1e-9) return s.day;
    }
    return null;
  };
  const leftBy = (day: string) => {
    const shippedBy = out
      .filter((s) => s.day <= day)
      .reduce((sum, s) => sum + s.quantity, 0);
    const n = Math.min(quantity, shippedBy - back - elsewhere);
    return Math.max(0, Number(n.toFixed(6)));
  };
  return {
    first: dayOf(Math.min(quantity, 1e-6)),
    last: dayOf(quantity),
    leftBy,
    lastBy: (day) => {
      const n = leftBy(day);
      return n > 0 ? dayOf(n) : null;
    },
  };
}

/** What an order's line is for; 0 when nothing more is to come of it. */
async function stillOrdered(fyo: Fyo, orderItem: string): Promise<number> {
  const [line] = (await fyo.db.getAllRaw(ModelNameEnum.SalesOrderItem, {
    fields: ['parent', 'quantity'],
    filters: { name: orderItem },
  })) as Row[];
  if (!line) return 0;
  const [order] = (await fyo.db.getAllRaw(ModelNameEnum.SalesOrder, {
    fields: ['status'],
    filters: { name: String(line.parent) },
  })) as Row[];
  return order?.status === 'confirmed' ? Number(line.quantity) : 0;
}

/**
 * How many units of an order's line this draft may bill at 8 % by its
 * shipments: those that left by `through`, less those the line's other live
 * invoices have at 8 %, later ones too. `orderLineShipped` leaves later ones
 * out, so without this an earlier draft could be raised onto units that a
 * later one already bills at 8 % (issue 264). Not counted: an invoice dated
 * while the rate applied, which has 8 % by its own date, and units no
 * shipment covers whose delivery day was stated: no more than were ordered
 * and are on no shipment.
 *
 * Goods that came back come off when they had left in time, or it isn't known
 * when: January's returns leave December's units as they were. An invoice made
 * from a shipment bills what left, and its credit note takes off what came
 * back: until then the returned units it bills are no claim, on this draft
 * and on the others alike, so the order of drafting doesn't matter.
 */
export async function unitsLeftAtCut(
  invoice: Doc,
  orderItem: string,
  through: string,
  spans: VatCutSpan[],
  /** What the draft has of the line at 8 %; what it is refused for. */
  asked = 0
): Promise<{
  /** Enough for `asked`; else the most that would be taken instead of it. */
  units: number;
  shipped: number;
  others: string[];
  /**
   * Units a credit note on `on`, made from the order, may free first, and
   * what this draft can have `after` it.
   */
  uncredited: { units: number; after: number; on: string[] };
}> {
  const { out, back, billed, live } = await orderLineMoves(
    invoice.fyo,
    orderItem
  );
  const total = (rows: { quantity: number }[]) =>
    rows.reduce((sum, r) => sum + r.quantity, 0);
  const self = String(invoice.name ?? '');
  const others = billed.flatMap((r) => {
    const quantity = Number(r.quantity);
    const doc = live.get(String(r.parent));
    if (!doc || doc.name === self) return [];
    if (quantity < 0 && !Number(doc.submitted)) return [];
    // A credit note goes with the invoice it credits.
    const name = quantity < 0 ? String(doc.returnAgainst ?? '') : doc.name;
    const of = live.get(String(name));
    const day = of && storedCalendarDate(of.date as string);
    const cut = isVatCutTemplate(String(r.tax ?? ''));
    return [
      {
        name: String(name),
        quantity,
        at8: cut && Boolean(day && vatCutDay(spans, day).ended),
        stated: deliveredOnOf(r.description),
      },
    ];
  });
  // Of the line at another rate on this draft.
  const own =
    total(
      ((invoice.items ?? []) as Doc[])
        .filter((r) => r.orderItem === orderItem)
        .map((r) => ({ quantity: Number(r.quantity) }))
    ) - asked;
  const at8 = others.filter((r) => r.at8);
  // Goods that had left in time and came back, or it isn't known when.
  const gone = back.filter((r) => r.left === null || r.left <= through);
  /**
   * What an invoice made from shipment `ref` bills of goods that came back to
   * it: they await its credit note, and are no claim on December's units.
   */
  const returnedOn = (ref: unknown) => {
    const came = total(gone.filter((r) => r.of && r.of === ref));
    const sent = total(out.filter((s) => s.name === ref));
    return { came, stayed: sent - came, sent };
  };
  const claims = [...new Set(at8.map((r) => r.name))].map((name) => {
    const net = total(at8.filter((r) => r.name === name));
    const { stayed, sent } = returnedOn(live.get(name)?.backReference);
    return Math.max(0, net - Math.max(0, Math.min(net, sent) - stayed));
  });
  // A return and its credit note both take units off; one alone doesn't.
  const credited = -total(others.filter((r) => r.quantity < 0));
  const stated = total(at8.filter((r) => r.stated));
  const shipped = total(out.filter((s) => s.day <= through)) - total(gone);
  const claimed = claims.reduce((sum, n) => sum + n, 0);
  const open = await stillOrdered(invoice.fyo, orderItem);
  /** Units on no shipment, by the order. */
  const toShip = open - (total(out) - total(back));
  /**
   * The same by what is billed, for an order that is closed or billed beyond,
   * without this draft's units at 8 %: once a credit note for `noted` more is
   * posted.
   */
  const beyond = (noted: number) =>
    own +
    total(others) -
    noted -
    (total(out) - Math.min(total(back), credited + noted));
  // The same for this draft, when it is made from a shipment.
  const mine = returnedOn(invoice.backReference);
  const room = (n: number) =>
    Math.max(
      0,
      Number((mine.came && n >= mine.stayed ? n + mine.came : n).toFixed(6))
    );
  /**
   * What is free for `asked`, when it fits. If not, the most that fits when
   * the draft is lowered to it. What a stated day covers can get less then, one
   * for one, so it is a quantity where that starts or ends, or what is free
   * there.
   */
  const most = (noted: number) => {
    const alone = beyond(noted);
    const claim = claimed - noted;
    const free = (n: number) => {
      const unshipped = Math.max(0, toShip, alone + n);
      const byWord = Math.min(stated, unshipped);
      // Below 0 when goods billed elsewhere have come back since.
      return room(shipped - Math.max(0, claim - byWord));
    };
    const fits = (n: number) => n <= free(n) + 1e-6;
    if (fits(asked)) return free(asked);
    const turns = [toShip, stated, claim, claim - shipped + mine.stayed, 0]
      .map((at) => at - alone)
      .filter((n) => n > 0 && n < asked);
    const all = [...turns, ...[asked, 0, ...turns].map(free)];
    return Math.max(0, ...all.filter((n) => n < asked && fits(n)));
  };
  // Goods back to a shipment no invoice is made from: an invoice made from the
  // order may bill them, and claims them until it is credited. Not those of
  // this draft's own shipment: crediting them elsewhere to bill them here
  // would bill goods that came back.
  const madeFrom = (name: string) => live.get(name)?.backReference;
  const invoiced = new Set<unknown>([
    invoice.backReference,
    ...[...live.values()]
      .filter((d) => !d.returnAgainst)
      .map((d) => d.backReference),
  ]);
  const onOrder = at8.filter((r) => !madeFrom(r.name));
  const pending =
    total(gone.filter((r) => !r.of || !invoiced.has(r.of))) +
    total(onOrder.filter((r) => r.quantity < 0));
  const uncredited = Math.max(0, Math.min(pending, total(onOrder)));
  return {
    units: most(0),
    shipped: Math.max(0, Number(shipped.toFixed(6))),
    others: [...new Set(at8.map((r) => r.name))],
    uncredited: {
      units: Number(uncredited.toFixed(6)),
      after: most(uncredited),
      on: [...new Set(onOrder.map((r) => r.name))].filter(
        (name) => total(onOrder.filter((r) => r.name === name)) > 0
      ),
    },
  };
}

/**
 * The days a sales line's goods left on a posted shipment, or a bill's came
 * on a posted receipt (issue 261).
 */
export async function shipmentDays(
  fyo: Fyo,
  invoice: Doc,
  row: Doc
): Promise<ShipmentDays> {
  if (invoice.backReference) {
    const { transfer } = MOVES[moveSideOf(invoice)];
    const [s] = (await fyo.db.getAllRaw(transfer, {
      fields: ['date'],
      filters: {
        name: String(invoice.backReference),
        submitted: true,
        cancelled: false,
      },
    })) as Row[];
    if (s) {
      const day = storedCalendarDate(s.date as string);
      const quantity = Number(row.quantity ?? 0);
      return {
        first: day,
        last: day,
        leftBy: (d) => (day && day <= d ? quantity : 0),
        lastBy: (d) => (day && day <= d ? day : null),
      };
    }
  }
  return typeof row.orderItem === 'string' && row.orderItem
    ? orderLineShipped(fyo, invoice, row.orderItem, Number(row.quantity ?? 0))
    : NOT_SHIPPED;
}

/** The day all of a line's goods had left, or come for a bill; or null. */
export async function shipmentDay(
  fyo: Fyo,
  invoice: Doc,
  row: Doc
): Promise<string | null> {
  return (await shipmentDays(fyo, invoice, row)).last;
}

/** The day of a sale's line (deliveryDay.ts `saleDay`). */
export async function saleLineDay(
  invoice: Doc,
  row: Doc,
  /** Given to a tool, and maybe not on the line. */
  deliveredOn: string | null = deliveredOnOf(row.description)
): Promise<SaleDay> {
  return saleDay({
    invoiceDate: vatInvoiceDate(invoice),
    shipmentDate: await shipmentDay(invoice.fyo, invoice, row),
    deliveredOn,
  });
}

export interface VatCutLine extends VatRateDay {
  /** The document's line, from 1. */
  line: number;
  item: string;
  tax: string;
  /** The usual rate's template, when the company still has it. */
  usual: string | null;
  /** The day stated on the line, whether or not it decides. */
  stated: string | null;
}

export interface VatCutReading {
  side: 'sales' | 'purchase';
  /** The invoice's date, after the cut. */
  invoiceDate: string;
  /** The cut that had ended by then. */
  cut: VatCutSpan;
  /** Every line on the 8 % template, delivered in the cut or not (`ended`). */
  lines: VatCutLine[];
}

/**
 * An invoice dated after the cut with lines on the 8 % template, and the day
 * that decides each; null when there is nothing to say.
 */
export async function vatCutReading(doc: Doc): Promise<VatCutReading | null> {
  const { fyo } = doc;
  const sales = doc.schemaName === ModelNameEnum.SalesInvoice;
  if (!sales && doc.schemaName !== ModelNameEnum.PurchaseInvoice) return null;
  if (!isVietnamCompany(fyo) || (doc as Invoice).isReturn) return null;
  const own = sales ? 'OUT' : 'IN';
  const rows = ((doc.items ?? []) as Doc[])
    .map((row, i) => ({ row, line: i + 1, tax: String(row.tax ?? '') }))
    .filter(
      (r) =>
        isVatCutTemplate(r.tax) && parseVatTemplateName(r.tax)?.side === own
    );
  if (!rows.length) return null;
  const invoiceDate = vatInvoiceDate(doc);
  const spans = await vatCutSpans(fyo);
  const { ended, from, through, basis } = vatCutDay(spans, invoiceDate);
  if (!ended) return null;
  const side = sales ? 'sales' : 'purchase';
  const lines: VatCutLine[] = [];
  for (const { row, line, tax } of rows) {
    const usual = usualTemplate(tax);
    const stated = sales ? deliveredOnOf(row.description) : null;
    lines.push({
      line,
      item: String(row.item ?? ''),
      tax,
      usual:
        usual && (await fyo.db.exists(ModelNameEnum.Tax, usual)) ? usual : null,
      stated,
      ...vatRateDay(spans, {
        side,
        invoiceDate,
        shipmentDate: sales ? await shipmentDay(fyo, doc, row) : null,
        // A day after the invoice's own can't have been a delivery.
        deliveredOn: stated && stated <= invoiceDate ? stated : null,
      }),
    });
  }
  return { side, invoiceDate, cut: { from, through, basis }, lines };
}

/**
 * States the day a sale's goods or service were delivered on the lines it
 * can decide, once on each. Rows not saved yet.
 *
 * - **Its 8 % lines,** when the invoice is dated after the cut.
 * - **Its lines with VAT** (issue 321), when the company paid VAT another way
 *   on that day than on the invoice's: on revenue or by deduction.
 *
 * Not given, a day already in such a line's description is taken off, so it is
 * always stated for this draft and never comes along from a copied line. Any
 * other line stays as it is, and the tools say that the day isn't kept
 * (agent-tools/vatCut.ts `deliveredOnSaid`).
 */
export async function stateDeliveredOn(
  doc: Doc,
  deliveredOn: string | undefined
): Promise<void> {
  if (doc.schemaName !== ModelNameEnum.SalesInvoice) return;
  if ((doc as Invoice).isReturn) return;
  if (!isVietnamCompany(doc.fyo)) return;
  const date = vatInvoiceDate(doc);
  const { ended } = await vatCutOn(doc.fyo, date);
  const rows = (doc.items ?? []) as Doc[];
  const withVat = await outputVatTaxes(
    doc.fyo,
    rows.map((row) => row.tax)
  );
  const decides = async (day: string | null | undefined) =>
    !!day && (await paidAnotherWay(doc.fyo, day, date));
  const given = await decides(deliveredOn);
  for (const row of rows) {
    const inCut = ended && isVatCutTemplate(row.tax);
    const around =
      withVat.has(String(row.tax ?? '')) &&
      (given || (await decides(deliveredOnOf(row.description))));
    if (!inCut && !around) continue;
    const now = deliveredOn
      ? withDeliveredOn(row.description, deliveredOn)
      : withoutDeliveredOn(row.description);
    if (now !== String(row.description ?? '').normalize('NFC'))
      await row.set('description', now);
  }
}
