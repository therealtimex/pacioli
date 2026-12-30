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
  /**
   * How many of this invoice's units had left by the end of a day; its credit
   * notes aren't taken off.
   */
  leftBy: (day: string) => number;
  /** The day on which the last of those left; null when none had. */
  lastBy: (day: string) => string | null;
  /** Of an order's line with a stated day: its units that the day is for. */
  byWord?: number;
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

/** The rows of shipments (receipts) and invoices about order lines. */
async function orderLineRows(
  fyo: Fyo,
  orderItems: string[],
  side: MoveSide = 'sales'
): Promise<{ shipped: Row[]; billed: Row[] }> {
  const of = MOVES[side];
  const read = async (schemaName: string, fields: string[]) =>
    orderItems.length
      ? ((await fyo.db.getAllRaw(schemaName, {
          fields: ['parent', 'quantity', ...fields],
          filters: { orderItem: ['in', orderItems] } as never,
        })) as Row[])
      : [];
  return {
    shipped: await read(of.transferItem, []),
    billed: await read(of.invoiceItem, ['tax', 'description']),
  };
}

/**
 * Every document that a sale's delivery days are read from, whatever its
 * state: the shipments, the other invoices and the orders of its order lines,
 * and the shipment it was made from. One made from the sale itself needs it
 * posted, so a draft has none.
 */
export async function saleDayDocuments(
  sale: Doc
): Promise<{ shipments: string[]; invoices: string[]; orders: string[] }> {
  const { fyo } = sale;
  const lines = [
    ...new Set(
      ((sale.items ?? []) as Doc[]).flatMap((row) =>
        row.orderItem ? [String(row.orderItem)] : []
      )
    ),
  ];
  const { shipped, billed } = await orderLineRows(fyo, lines);
  const ordered = lines.length
    ? ((await fyo.db.getAllRaw(ModelNameEnum.SalesOrderItem, {
        fields: ['parent'],
        filters: { name: ['in', lines] } as never,
      })) as Row[])
    : [];
  const parents = (rows: Row[]) => new Set(rows.map((r) => String(r.parent)));
  const shipments = parents(shipped);
  if (sale.backReference) shipments.add(String(sale.backReference));
  const invoices = parents(billed);
  invoices.delete(String(sale.name ?? ''));
  return {
    shipments: [...shipments],
    invoices: [...invoices],
    orders: [...parents(ordered)],
  };
}

/** An order line's shipments (receipts) and invoices, as they stand now. */
async function orderLineMoves(
  fyo: Fyo,
  orderItem: string,
  side: MoveSide = 'sales'
) {
  const of = MOVES[side];
  const { shipped, billed } = await orderLineRows(fyo, [orderItem], side);
  const posted = new Map(
    (
      (await fyo.db.getAllRaw(of.transfer, {
        fields: ['name', 'date', 'returnAgainst', 'backReference', 'created'],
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
        /** Which of a day's came first. */
        made: String(r.created ?? ''),
        // A return: the shipment whose goods came back.
        returns: String(r.returnAgainst ?? ''),
        from: String(r.backReference ?? ''),
      },
    ])
  );
  const moves = shipped
    .filter((r) => posted.has(String(r.parent)))
    .map((r) => ({
      ...posted.get(String(r.parent))!,
      quantity: Number(r.quantity),
    }));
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
        name: m.name,
        quantity: -m.quantity,
        of: m.returns,
        day: m.day,
        made: m.made,
        /** The day they had left; null: not known. */
        left: posted.get(m.returns)?.day ?? null,
        /** The credit note that took them back, and its invoice; '': not known. */
        note: m.from,
        credits: String(live.get(m.from)?.returnAgainst ?? ''),
      })),
    billed,
    live,
  };
}

type OrderLineMoves = Awaited<ReturnType<typeof orderLineMoves>>;

/**
 * What the shipments took of an order's line, for the units on no shipment
 * that a stated `day` can be for.
 *
 * `ofOrder`, off what was ordered: the most that the customer had of it at
 * any time from `day` on, by the shipments. With the units delivered by then
 * that no shipment shows, that was no more than the order. So goods that came
 * back by `day` can have been delivered again by then, and later ones can't;
 * and sending those again takes no other unit. `ofBills`, off what is billed
 * net of `credited`: all that left, but for what a return and a credit note
 * both took off.
 */
function takenByShipments(
  { out, back }: Pick<OrderLineMoves, 'out' | 'back'>,
  day: string,
  credited: number
): { ofOrder: number; ofBills: number } {
  const moves = [
    ...out,
    ...back.map((m) => ({ ...m, quantity: -m.quantity })),
  ].sort((a, b) =>
    a.day !== b.day ? (a.day < b.day ? -1 : 1) : a.made < b.made ? -1 : 1
  );
  let has = 0;
  for (const m of moves) if (m.day <= day) has += m.quantity;
  let ofOrder = has;
  for (const m of moves)
    if (m.day > day) ofOrder = Math.max(ofOrder, (has += m.quantity));
  const sum = (rows: { quantity: number }[]) =>
    rows.reduce((n, m) => n + m.quantity, 0);
  return { ofOrder, ofBills: sum(out) - Math.min(sum(back), credited) };
}

/**
 * How many units of an order's line are on no shipment when `bills` are
 * billed: those ordered, while more is to come of it (`open`); for an order
 * that is closed or billed beyond, those billed.
 */
const onNoShipment = (
  taken: { ofOrder: number; ofBills: number },
  { ordered, open }: { ordered: number; open: number },
  bills: number
) =>
  Math.max(
    0,
    open - taken.ofOrder,
    Math.min(bills - taken.ofBills, Math.max(ordered, bills) - taken.ofOrder)
  );

/**
 * The moves for a posted sale (`self`): without what came back for other
 * invoices after it was posted, by the ledger rows: the goods return and, for
 * as many units, its credit note, if that was posted later too. The shipment
 * that such goods went back to is only the latest, so they say nothing about
 * this invoice's own days.
 *
 * A credit note whose goods haven't come back counts always: the customer
 * still has them, and another invoice of the order has to have their days.
 * A draft goes by everything, and so does the invoice posted from it.
 */
async function asPosted(
  fyo: Fyo,
  self: string,
  moves: OrderLineMoves
): Promise<OrderLineMoves> {
  const { back, billed, live } = moves;
  if (!Number(live.get(self)?.submitted)) return moves;
  const others = back.filter((r) => r.credits && r.credits !== self);
  if (!others.length) return moves;
  const first = async (ledger: string, type: string, names: string[]) => {
    const out = new Map<string, string>();
    if (!names.length) return out;
    const rows = (await fyo.db.getAllRaw(ledger, {
      fields: ['referenceName', 'created'],
      filters: { referenceType: type, referenceName: ['in', names] },
    })) as Row[];
    for (const r of rows) {
      const [name, at] = [String(r.referenceName), String(r.created ?? '')];
      if (at < (out.get(name) ?? '~')) out.set(name, at);
    }
    return out;
  };
  const { AccountingLedgerEntry, StockLedgerEntry } = ModelNameEnum;
  const { SalesInvoice, Shipment } = ModelNameEnum;
  const unique = (names: string[]) => [...new Set(names)];
  const invoices = await first(AccountingLedgerEntry, SalesInvoice, [
    self,
    ...unique(others.map((r) => r.note)),
  ]);
  const goods = await first(
    StockLedgerEntry,
    Shipment,
    unique(others.map((r) => r.name))
  );
  const posted = invoices.get(self);
  const isLater = (at?: string) => !!at && !!posted && at > posted;
  const later = new Set(others.filter((r) => isLater(goods.get(r.name))));
  const units = new Map<string, number>();
  for (const { note, quantity } of later)
    if (isLater(invoices.get(note)))
      units.set(note, (units.get(note) ?? 0) + quantity);
  return {
    ...moves,
    back: back.filter((r) => !later.has(r)),
    billed: billed.map((r) => {
      const note = String(r.parent);
      const its = Math.min(-Number(r.quantity), units.get(note) ?? 0);
      if (its <= 0) return r;
      units.set(note, (units.get(note) ?? 0) - its);
      return { ...r, quantity: Number(r.quantity) + its };
    }),
  };
}

/**
 * The shipments without what came back of each, but for the units that an
 * invoice's own credit notes took back (`credited`): January's returns leave
 * December's units as they were. `back`: what isn't known to be of one.
 */
function stayedOut({ out, back }: OrderLineMoves, credited: number) {
  const returned = new Map<string, number>();
  for (const r of back)
    returned.set(r.of, (returned.get(r.of) ?? 0) + r.quantity);
  let own = credited;
  const sent = out.map((s) => {
    const its = Math.min(s.quantity, returned.get(s.name) ?? 0);
    returned.set(s.name, (returned.get(s.name) ?? 0) - its);
    const kept = Math.min(its, own);
    own -= kept;
    return { ...s, quantity: s.quantity - its + kept };
  });
  const rest = [...returned.values()].reduce((sum, n) => sum + n, 0);
  return { sent, back: Math.max(0, rest - own) };
}

/**
 * How many units of a sales order's line are on no shipment: those ordered, or
 * for an order that is closed or billed beyond, those billed. Only such units
 * can have left on a stated day without a shipment that says otherwise. They
 * go to the invoices with a stated day in the order they were drafted:
 * `earlier`, and what is `left` for this one.
 */
async function byStatedDay(
  invoice: Doc,
  orderItem: string,
  moves: OrderLineMoves,
  isEarlier: (name: string) => boolean,
  /** This line's, if any. */
  stated: string | null
): Promise<{ earlier: number; left: number }> {
  const none = { earlier: 0, left: 0 };
  const { billed, live } = moves;
  if (moveSideOf(invoice) !== 'sales') return none;
  const self = String(invoice.name ?? '');
  const rows = ((invoice.items ?? []) as Doc[]).filter(
    (r) => r.orderItem === orderItem
  );
  let bills = rows.reduce((sum, r) => sum + Number(r.quantity ?? 0), 0);
  let credited = 0;
  let earlier = 0;
  let day = stated ?? '';
  for (const r of billed) {
    const doc = live.get(String(r.parent));
    if (!doc || String(r.parent) === self) continue;
    const quantity = Number(r.quantity);
    if (quantity < 0 && !Number(doc.submitted)) continue;
    // A credit note goes with the invoice it credits.
    const of = quantity < 0 ? String(doc.returnAgainst ?? '') : doc.name;
    bills += quantity;
    if (quantity < 0) credited -= quantity;
    const its = deliveredOnOf(r.description);
    if (!its) continue;
    if (!stated && its > day) day = its;
    if (isEarlier(String(of))) earlier += quantity;
  }
  if (!day) return none;
  const units = onNoShipment(
    takenByShipments(moves, day, credited),
    await orderedUnits(invoice.fyo, orderItem),
    bills
  );
  const taken = Math.max(0, Math.min(units, earlier));
  return { earlier: taken, left: units - taken };
}

/**
 * The days an order line's goods, as far as this invoice bills them, were
 * delivered: the posted shipments in order of date, taken by what the line's
 * invoices bill, this one last. Null where the shipments don't cover them, or
 * where a stated day has them (`byStatedDay`).
 */
async function orderLineShipped(
  fyo: Fyo,
  invoice: Doc,
  orderItem: string,
  quantity: number,
  /** The delivery day stated for the line. */
  given: string | null
): Promise<ShipmentDays> {
  const stated = moveSideOf(invoice) === 'sales' ? given : null;
  const self = String(invoice.name ?? '');
  const all = await orderLineMoves(fyo, orderItem, moveSideOf(invoice));
  if (!all.out.length) return NOT_SHIPPED;
  const moves =
    moveSideOf(invoice) === 'sales' ? await asPosted(fyo, self, all) : all;
  const { out, billed, live } = moves;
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
  const word = await byStatedDay(invoice, orderItem, moves, earlier, stated);
  elsewhere = Math.max(0, elsewhere - word.earlier);
  // Units by a stated day can be on no shipment, so no return shows that they
  // were credited: this line without them. Of several lines, only what the
  // others can't have been credited for.
  const onOthers =
    ((invoice.items ?? []) as Doc[])
      .filter((r) => r.orderItem === orderItem)
      .reduce((sum, r) => sum + Number(r.quantity ?? 0), 0) - quantity;
  const net = stated
    ? Math.max(0, quantity - Math.max(0, credited - onOthers))
    : quantity;
  const covered = stated ? Math.min(net, word.left) : 0;
  const onShipment = net - covered;
  if (onShipment <= 1e-6) return { ...NOT_SHIPPED, byWord: covered };
  // Goods that came back were not delivered: they use up what was shipped,
  // except those this invoice's own credit notes took back.
  const { sent, back } =
    moveSideOf(invoice) === 'sales'
      ? stayedOut(moves, stated ? 0 : credited)
      : {
          sent: out,
          back: Math.max(
            0,
            moves.back.reduce((sum, r) => sum + r.quantity, 0) - credited
          ),
        };
  /** The day the `n`th of the line's units on a shipment left. */
  const dayOf = (n: number) => {
    let need = n + back + elsewhere;
    for (const s of sent) {
      need -= s.quantity;
      if (need <= 1e-9) return s.day;
    }
    return null;
  };
  const sentBy = (day: string) => {
    const shippedBy = sent
      .filter((s) => s.day <= day)
      .reduce((sum, s) => sum + s.quantity, 0);
    const n = Math.min(onShipment, shippedBy - back - elsewhere);
    return Math.max(0, Number(n.toFixed(6)));
  };
  // What the stated day can't be for left on a shipment, at the latest on the
  // last one, even if so much came back that none is left to show for it.
  const last = dayOf(onShipment) ?? (stated ? out[out.length - 1].day : null);
  if (stated && last && last <= stated && (covered || !dayOf(onShipment)))
    return { ...NOT_SHIPPED, byWord: covered };
  // Of the whole line: with the units by the stated day, and with those that
  // were credited, as who reads this takes the credit notes off.
  const stating = (day: string) =>
    stated && stated <= day ? quantity - onShipment : 0;
  return {
    ...(stated ? { byWord: covered } : {}),
    first: dayOf(Math.min(onShipment, 1e-6)),
    last,
    leftBy: (day) => sentBy(day) + stating(day),
    lastBy: (day) => {
      const n = sentBy(day);
      const its = n > 0 ? dayOf(n) : null;
      return stating(day) > 1e-6 && (!its || its < stated!) ? stated : its;
    },
  };
}

/** What an order's line is for, and what of it is still `open`: all, or 0. */
async function orderedUnits(
  fyo: Fyo,
  orderItem: string
): Promise<{ ordered: number; open: number }> {
  const [line] = (await fyo.db.getAllRaw(ModelNameEnum.SalesOrderItem, {
    fields: ['parent', 'quantity'],
    filters: { name: orderItem },
  })) as Row[];
  if (!line) return { ordered: 0, open: 0 };
  const [order] = (await fyo.db.getAllRaw(ModelNameEnum.SalesOrder, {
    fields: ['status'],
    filters: { name: String(line.parent) },
  })) as Row[];
  const ordered = Number(line.quantity);
  return { ordered, open: order?.status === 'confirmed' ? ordered : 0 };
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
  /**
   * Others at 8 % by a stated day, for more units than are on no shipment
   * (`left`), though goods left after `through`: what this draft can have
   * `after` they are lowered to those. Null when there are none.
   */
  overWord: {
    units: number;
    left: number;
    after: number;
    on: string[];
    /** One of them is posted, so it can't be lowered. */
    posted: boolean;
  } | null;
}> {
  const moves = await orderLineMoves(invoice.fyo, orderItem);
  const { out, back, billed, live } = moves;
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
  const order = await orderedUnits(invoice.fyo, orderItem);
  /** Billed without this draft's units at 8 %. */
  const without = own + total(others);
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
  const most = (
    noted: number,
    /** Less at 8 % by a stated day than now, by the note or a lower draft. */
    { byNote = 0, byDraft = 0 } = {}
  ) => {
    const taken = takenByShipments(moves, through, credited + noted);
    const billed = without - noted - byDraft;
    const claim = claimed - noted - byDraft;
    const word = stated - byNote - byDraft;
    const free = (n: number) => {
      const byWord = Math.min(word, onNoShipment(taken, order, billed + n));
      // Below 0 when goods billed elsewhere have come back since.
      return room(shipped - Math.max(0, claim - byWord));
    };
    const fits = (n: number) => n <= free(n) + 1e-6;
    if (fits(asked)) return free(asked);
    const { ordered, open } = order;
    // The bills at which the units on no shipment start or stop growing with
    // them, or reach one of these.
    const turns = [
      ...[0, open - taken.ofOrder, ordered - taken.ofOrder],
      ...[word, claim, claim - shipped + mine.stayed],
    ]
      .flatMap((at) => [at + taken.ofBills, at + taken.ofOrder])
      .concat(ordered)
      .map((bills) => bills - billed)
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
  // The note can be for an invoice with a stated day, or for another.
  const onWord = Math.max(0, total(onOrder.filter((r) => r.stated)));
  const notOnWord = Math.max(0, total(onOrder) - onWord);
  const units = most(0);
  const after = Math.min(
    ...[uncredited - notOnWord, Math.min(uncredited, onWord)].map((byNote) =>
      most(uncredited, { byNote: Math.max(0, byNote) })
    )
  );
  const left = onNoShipment(
    takenByShipments(moves, through, credited),
    order,
    without + asked
  );
  const byWord = at8.filter((r) => r.stated);
  const isOver = stated > left && out.some((s) => s.day > through);
  return {
    units,
    overWord: isOver
      ? {
          units: Number(stated.toFixed(6)),
          left: Number(left.toFixed(6)),
          after: most(0, { byDraft: stated - left }),
          on: [...new Set(byWord.map((r) => r.name))],
          posted: byWord.some((r) => Number(live.get(r.name)?.submitted)),
        }
      : null,
    shipped: Math.max(0, Number(shipped.toFixed(6))),
    others: [...new Set(at8.map((r) => r.name))],
    uncredited: {
      units: Number(uncredited.toFixed(6)),
      after,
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
  row: Doc,
  /** Given to a tool, and maybe not on the line yet. */
  deliveredOn: string | null = deliveredOnOf(row.description)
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
    ? orderLineShipped(
        fyo,
        invoice,
        row.orderItem,
        Number(row.quantity ?? 0),
        deliveredOn
      )
    : NOT_SHIPPED;
}

/** The day all of a line's goods had left, or come for a bill; or null. */
export async function shipmentDay(
  fyo: Fyo,
  invoice: Doc,
  row: Doc,
  /** Given to a tool, and maybe not on the line yet. */
  deliveredOn?: string | null
): Promise<string | null> {
  return (await shipmentDays(fyo, invoice, row, deliveredOn)).last;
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
    shipmentDate: await shipmentDay(invoice.fyo, invoice, row, deliveredOn),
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
