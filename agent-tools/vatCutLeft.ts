/**
 * Pacioli (#264, task vt2): goods delivered while Vietnam's 8 % VAT rate
 * applied, on a sales draft dated after it ended, at the usual rate: the item
 * was moved to 10 % in between, so the customer may pay too much VAT. For the
 * person who approves it. Display only: not hashed, not signed, never a
 * refusal.
 *
 * The rule is the one for 8 % lines (models/regionalModels/vn/vatCut.ts): the
 * same spans and the same shipment days, else a stated day of delivery.
 *
 * Goods that were always at 10 % would get the note on every such invoice, so
 * it needs a sign in the books that these were at 8 %: the order's line or the
 * quote's, the item's tax on the day they left, or its last posted sale in the
 * cut. With none, nothing is said. An order at 10 % is no sign against: no
 * person approves a sales order, so the approver can't see that choice. No sign can show that the goods were
 * rightly at 8 %: the note asks.
 *
 * On an approval the signs are read as they stood when it was requested
 * (`asOf`), so nothing recorded later makes the note come or go. An order
 * line's tax can't change once confirmed. The day the goods left is live, as
 * vatCutNote's is, and the note names it.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { companyTimeZone, dateIn } from 'models/companyTimeZone';
import {
  VatCutSpan,
  deliveredOnOf,
  shipmentDays,
  usualTemplate,
  vatCutDay,
  vatCutSpans,
  vatInvoiceDate,
} from 'models/regionalModels/vn/vatCut';
import { ModelNameEnum } from 'models/types';
import type { HouseholdWords as Words } from 'regional/vnHouseholdTax';
import { storedCalendarDate } from 'utils/dates';
import { AGENT_TOOL_CALL } from './store';

type Row = Record<string, unknown>;

const CUT = 'VAT-8-OUT';

/** What in the books shows the goods at 8 %. */
export type VatCutSign =
  /** The line of the order they were sold on. */
  | { of: 'order'; order: string }
  /** The quote the draft was made from. */
  | { of: 'quote'; quote: string }
  /** The item's own tax, or its group's; `moved`: when it left 8 %. */
  | { of: 'item'; moved: { on: string; to: string | null } | null }
  /** Its last posted sale while the rate applied. */
  | { of: 'sale'; invoice: string; day: string };

export interface VatCutLeftLine {
  line: number;
  item: string;
  /** The usual rate's template, which the line is on. */
  tax: string;
  /** The day the goods left, or the stated day of delivery. */
  day: string;
  of: 'shipment' | 'stated';
  /** Only part of the line had left by the rate's last day. */
  part: boolean;
  sign: VatCutSign;
  words: Words;
}

export interface VatCutLeft {
  invoiceDate: string;
  /** The last day of the rate that applied when they left, and its basis. */
  through: string;
  basis: string;
  /** A VAT invoice already issued to the customer: not to be drafted again. */
  issued: boolean;
  lines: VatCutLeftLine[];
  /** For the agent: every sentence in English, then the way out. */
  message: string;
}

/** 2026-12-31 → 31/12/2026, as Vietnamese papers write it. */
const dmy = (iso: string) => iso.split('-').reverse().join('/');
const at = (v: unknown) => new Date(v as string | Date).getTime();

/** The tools that take `deliveredOn` for a sale. */
const DRAFTED_BY = [
  'create_draft_sales_invoice',
  'update_draft_invoice',
  'draft_invoice_from_order',
  'draft_invoice_from_shipment',
  'convert_quote_to_invoice',
];

/**
 * The day of delivery stated for a draft. It is written into 8 % lines only
 * (stateDeliveredOn), so for the others it is read from the recorded request
 * of the last call that made or changed the draft.
 */
async function statedDay(
  fyo: Fyo,
  invoice: string,
  asOf: number
): Promise<string | null> {
  const calls = (await fyo.db.getAllRaw(AGENT_TOOL_CALL, {
    fields: ['request', 'created'],
    filters: {
      tool: ['in', DRAFTED_BY],
      status: 'completed',
      referenceType: ModelNameEnum.SalesInvoice,
      referenceName: invoice,
    },
  })) as Row[];
  const last = calls
    .filter((c) => at(c.created) <= asOf)
    .sort((a, b) => at(a.created) - at(b.created))
    .pop();
  const request = parsed(last?.request);
  return typeof request?.deliveredOn === 'string' ? request.deliveredOn : null;
}

function parsed(json: unknown): Row | null {
  try {
    const v = JSON.parse(String(json ?? '')) as unknown;
    return v && typeof v === 'object' ? (v as Row) : null;
  } catch {
    return null;
  }
}

/** The order line's own sign, when the line fulfils one at 8 %. */
async function orderSign(
  fyo: Fyo,
  orderItem: unknown
): Promise<VatCutSign | null> {
  if (typeof orderItem !== 'string' || !orderItem) return null;
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.SalesOrderItem, {
    fields: ['tax', 'parent'],
    filters: { name: orderItem },
  })) as Row[];
  return row?.tax === CUT ? { of: 'order', order: String(row.parent) } : null;
}

/** A quote's line for the same item, when the draft was made from one. */
async function quoteSign(
  fyo: Fyo,
  quote: unknown,
  item: string
): Promise<VatCutSign | null> {
  if (typeof quote !== 'string' || !quote) return null;
  const rows = await fyo.db.getAllRaw(ModelNameEnum.SalesQuoteItem, {
    fields: ['name'],
    filters: { parent: quote, item, tax: CUT },
  });
  return rows.length ? { of: 'quote', quote } : null;
}

interface ItemTaxOn {
  /** At 8 % on the day, at any time of it. */
  at8: boolean;
  /** When it was moved off 8 %: after that day, or the last time before. */
  moved: { on: string; to: string | null } | null;
}

/**
 * The item's own tax, or its group's, on `day`, from its recorded changes up
 * to `asOf`. Never its tax now alone: an item set to 8 % by mistake after the
 * goods left was not at 8 % when they did. A group's change leaves no record,
 * so the group's tax is today's.
 */
async function itemTaxOn(
  fyo: Fyo,
  item: string,
  day: string,
  asOf: number
): Promise<ItemTaxOn> {
  const { timeZone } = await companyTimeZone(fyo);
  const changes = (
    (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
      fields: ['before', 'after', 'created'],
      filters: {
        kind: 'ItemChanged',
        targetType: ModelNameEnum.Item,
        targetName: item,
      },
    })) as Row[]
  )
    .map((r) => ({
      at: at(r.created),
      // The company's day: stored in UTC, 00:30 on 1 January is still 2026.
      on: dateIn(new Date(at(r.created)), timeZone),
      before: (parsed(r.before)?.tax as string) || null,
      after: (parsed(r.after)?.tax as string) || null,
    }))
    .filter((c) => c.before !== c.after)
    .sort((a, b) => a.at - b.at);
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.Item, {
    fields: ['tax', 'itemGroup'],
    filters: { name: item },
  })) as Row[];
  const [group] = row?.itemGroup
    ? ((await fyo.db.getAllRaw(ModelNameEnum.ItemGroup, {
        fields: ['tax'],
        filters: { name: String(row.itemGroup) },
      })) as Row[])
    : [];
  // With no tax of its own an item takes its group's (InvoiceItem's formula).
  const is8 = (own: unknown) => (own || group?.tax) === CUT;
  // The first change from that day on tells the tax it began with.
  const next = changes.find((c) => c.on >= day);
  const known = changes.filter((c) => c.at <= asOf);
  const at8 =
    is8(next ? next.before : row?.tax) ||
    known.some((c) => c.on === day && is8(c.after));
  const off = known.filter((c) => is8(c.before) && !is8(c.after));
  const move = at8
    ? off.find((c) => c.on >= day)
    : off.filter((c) => c.on < day).pop();
  return { at8, moved: move ? { on: move.on, to: move.after } : null };
}

/**
 * The item's last sale dated in a cut, at 8 % or the usual rate, that was
 * posted at `asOf`. Both on one day: the one at 8 %.
 */
async function lastSale(
  fyo: Fyo,
  item: string,
  usual: string,
  spans: VatCutSpan[],
  asOf: number
): Promise<{ invoice: string; day: string; at8: boolean } | null> {
  const rows = (
    (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoiceItem, {
      fields: ['parent', 'tax', 'quantity'],
      filters: { item, tax: ['in', [CUT, usual]] },
    })) as Row[]
  ).filter((r) => Number(r.quantity) > 0);
  if (!rows.length) return null;
  const at8 = new Set(
    rows.filter((r) => r.tax === CUT).map((r) => String(r.parent))
  );
  const sales = (
    (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
      fields: ['name', 'date'],
      filters: {
        name: ['in', [...new Set(rows.map((r) => String(r.parent)))]],
        submitted: true,
      },
    })) as Row[]
  )
    .map((r) => {
      const invoice = String(r.name);
      const day = storedCalendarDate(r.date as string) ?? '';
      return { invoice, day, at8: at8.has(invoice) };
    })
    .filter((s) => s.day && vatCutDay(spans, s.day).inForce)
    .sort((a, b) =>
      a.day !== b.day ? (a.day < b.day ? 1 : -1) : Number(b.at8) - Number(a.at8)
    );
  for (const s of sales) if (await postedAt(fyo, s.invoice, asOf)) return s;
  return null;
}

/** Whether a sale was posted, and not cancelled, at `asOf`: by its ledger. */
async function postedAt(
  fyo: Fyo,
  invoice: string,
  asOf: number
): Promise<boolean> {
  const rows = (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['created', 'reverts'],
      filters: {
        referenceType: ModelNameEnum.SalesInvoice,
        referenceName: invoice,
      },
    })) as Row[]
  ).filter((r) => at(r.created) <= asOf);
  return rows.length > 0 && !rows.some((r) => r.reverts);
}

/** The first sign that the goods were at 8 %, or null. */
async function signOf(
  doc: Doc,
  row: Doc,
  usual: string,
  day: string,
  spans: VatCutSpan[],
  asOf: number
): Promise<VatCutSign | null> {
  const { fyo } = doc;
  const item = String(row.item ?? '');
  const sold =
    (await orderSign(fyo, row.orderItem)) ??
    (await quoteSign(fyo, doc.quote, item));
  if (sold) return sold;
  const { at8, moved } = await itemTaxOn(fyo, item, day, asOf);
  if (at8) return { of: 'item', moved };
  const sale = await lastSale(fyo, item, usual, spans, asOf);
  // Moved before the goods left, then sold at 10 % while 8 % applied: that
  // looks like a correction, so these goods were at 10 %.
  if (moved && !(sale && !sale.at8 && sale.day >= moved.on))
    return { of: 'item', moved };
  return sale?.at8
    ? { of: 'sale', invoice: sale.invoice, day: sale.day }
    : null;
}

/** `requested`: on an approval, where the signs are read as at its request. */
function signWords(sign: VatCutSign, requested: boolean): Words {
  if (sign.of === 'order')
    return {
      en: `Order ${sign.order} has this line at 8%.`,
      vi: `Đơn hàng ${sign.order} ghi dòng này ở mức 8%.`,
      pl: `W zamówieniu ${sign.order} ten wiersz ma 8%.`,
    };
  if (sign.of === 'sale')
    return {
      en: `This item was last sold at 8% on ${dmy(sign.day)} (${
        sign.invoice
      }), while that rate applied.`,
      vi: `Lần bán gần nhất khi còn áp dụng mức này, ngày ${dmy(sign.day)} (${
        sign.invoice
      }), mặt hàng này tính 8%.`,
      pl: `Ostatnia sprzedaż tej pozycji, gdy ta stawka obowiązywała, ${dmy(
        sign.day
      )} (${sign.invoice}), miała 8%.`,
    };
  if (sign.of === 'quote')
    return {
      en: `Quote ${sign.quote} has this item at 8%.`,
      vi: `Báo giá ${sign.quote} ghi mặt hàng này ở mức 8%.`,
      pl: `W ofercie ${sign.quote} ta pozycja ma 8%.`,
    };
  const { moved } = sign;
  const on = moved && dmy(moved.on);
  return moved
    ? moved.to === usualTemplate(CUT)
      ? {
          en: `The item was changed from 8% to 10% on ${on!}.`,
          vi: `Mặt hàng này đã được đổi từ 8% sang 10% ngày ${on!}.`,
          pl: `Stawkę tej pozycji zmieniono z 8% na 10% dnia ${on!}.`,
        }
      : {
          en: `The item was changed from 8% to another tax on ${on!}.`,
          vi: `Mặt hàng này đã được đổi từ 8% sang mẫu thuế khác ngày ${on!}.`,
          pl: `Stawkę tej pozycji zmieniono z 8% na inny podatek dnia ${on!}.`,
        }
    : requested
    ? {
        en: 'The item’s own tax was 8% when this approval was requested.',
        vi: 'Khi yêu cầu duyệt được gửi, thuế của mặt hàng này là 8%.',
        pl: 'Gdy poproszono o to zatwierdzenie, podatek tej pozycji wynosił 8%.',
      }
    : {
        en: 'The item’s own tax is 8%.',
        vi: 'Thuế của mặt hàng này là 8%.',
        pl: 'Podatek tej pozycji wynosi 8%.',
      };
}

function wordsOf(
  l: Omit<VatCutLeftLine, 'words'>,
  through: string,
  requested: boolean
): Words {
  const day = dmy(l.day);
  const last = dmy(through);
  const sign = signWords(l.sign, requested);
  const head = {
    en: `Line ${l.line}, ${l.item}`,
    vi: `Dòng ${l.line}, ${l.item}`,
    pl: `Wiersz ${l.line}, ${l.item}`,
  };
  if (l.of === 'stated')
    return {
      en: `${head.en}: whoever drafted this says the goods or service were delivered on ${day}, while the 8% rate applied (to ${last}), but this line is at 10%. No shipment in the books shows that day. ${sign.en}`,
      vi: `${head.vi}: người lập hóa đơn khai rằng đã giao hàng hoặc hoàn thành dịch vụ ngày ${day}, khi còn áp dụng thuế suất 8% (đến hết ngày ${last}), nhưng dòng này đang tính 10%. Không có phiếu giao hàng nào trên sổ thể hiện ngày đó. ${sign.vi}`,
      pl: `${head.pl}: osoba, która to przygotowała, podaje, że towar lub usługę dostarczono ${day}, gdy obowiązywała stawka 8% (do ${last}), ale ten wiersz ma 10%. Żadne wydanie w księgach nie pokazuje tego dnia. ${sign.pl}`,
    };
  if (l.part)
    return {
      en: `${head.en}: part of these goods left on ${day}, while the 8% rate applied (to ${last}), but the whole line is at 10%. ${sign.en}`,
      vi: `${head.vi}: một phần số hàng này đã xuất ngày ${day}, khi còn áp dụng thuế suất 8% (đến hết ngày ${last}), nhưng cả dòng đang tính 10%. ${sign.vi}`,
      pl: `${head.pl}: część tego towaru wydano ${day}, gdy obowiązywała stawka 8% (do ${last}), ale cały wiersz ma 10%. ${sign.pl}`,
    };
  return {
    en: `${head.en}: the goods left on ${day}, while the 8% rate applied (to ${last}), but this line is at 10%. ${sign.en}`,
    vi: `${head.vi}: hàng đã xuất ngày ${day}, khi còn áp dụng thuế suất 8% (đến hết ngày ${last}), nhưng dòng này đang tính 10%. ${sign.vi}`,
    pl: `${head.pl}: towar wydano ${day}, gdy obowiązywała stawka 8% (do ${last}), ale ten wiersz ma 10%. ${sign.pl}`,
  };
}

/** For the agent: what the Human decides, then how to draft it at 8 %. */
function messageOf(doc: Doc, lines: VatCutLeftLine[], through: string) {
  const whole = lines.filter((l) => !l.part);
  const part = lines.filter((l) => l.part);
  const stated = whole.filter((l) => l.of === 'stated');
  const fromSource = Boolean(doc.backReference || doc.order);
  const taxes = whole
    .map((l) => `{ line: ${l.line}, tax: "${CUT}" }`)
    .join(', ');
  const steps: string[] = [];
  if (doc.invoiceNumber)
    steps.push(
      'the VAT invoice already issued to them must itself be corrected or replaced; ask their accountant, and leave this draft as issued'
    );
  else if (whole.length)
    steps.push(
      fromSource
        ? `discard this draft and draft it again from the same ${
            doc.backReference ? 'shipment' : 'order'
          } with lineTaxes [${taxes}]${
            stated.length ? ` and deliveredOn "${stated[0].day}"` : ''
          }`
        : `update_draft_invoice with tax "${CUT}" on line ${whole
            .map((l) => l.line)
            .join(', ')} and deliveredOn "${whole[0].day}"`
    );
  if (part.length && !doc.invoiceNumber)
    steps.push(
      `for line ${part
        .map((l) => l.line)
        .join(
          ', '
        )}, only what had left by ${through} takes 8%: discard this draft, invoice that quantity first, on its own invoice, with ${CUT} for the line, then the rest at 10%`
    );
  return `${lines
    .map((l) => l.words.en)
    .join(
      ' '
    )} Ask the Human which rate these goods had when they were delivered: some goods never had 8%. If it was 10%, nothing changes. If it was 8%, the customer would pay too much VAT: ${steps.join(
    '; and '
  )}.${
    doc.invoiceNumber
      ? ''
      : ' An open approval request of this draft is rejected first.'
  }`;
}

/**
 * The note, or null when there is nothing to say. `asOf`: the instant the
 * approval was requested; left out, now. Advice beside the document, so a
 * failed read gives none, never a page or an approval that can't open.
 */
export async function vatCutLeft(
  doc: Doc,
  asOf?: string | null
): Promise<VatCutLeft | null> {
  try {
    return await read(doc, asOf);
  } catch {
    return null;
  }
}

async function read(
  doc: Doc,
  asOf?: string | null
): Promise<VatCutLeft | null> {
  const { fyo } = doc;
  if (doc.schemaName !== ModelNameEnum.SalesInvoice || !isVietnamCompany(fyo))
    return null;
  if (doc.submitted || doc.cancelled || doc.returnAgainst) return null;
  const usual = usualTemplate(CUT);
  const rows = ((doc.items ?? []) as Doc[])
    .map((row, i) => ({ row, line: i + 1 }))
    .filter(({ row }) => row.tax === usual);
  if (!usual || !rows.length) return null;
  const until = asOf ? at(asOf) : Infinity;
  const spans = await vatCutSpans(fyo, until);
  const invoiceDate = vatInvoiceDate(doc);
  if (!vatCutDay(spans, invoiceDate).ended) return null;
  // Without its template nothing can be drafted at 8 % again.
  if (!(await fyo.db.exists(ModelNameEnum.Tax, CUT))) return null;
  let recorded: string | null | undefined;
  const lines: VatCutLeftLine[] = [];
  let cut: VatCutSpan | null = null;
  for (const { row, line } of rows) {
    const shipped = await shipmentDays(fyo, doc, row);
    if (!shipped.last && recorded === undefined)
      recorded = await statedDay(fyo, String(doc.name ?? ''), until);
    // A day after the invoice's own can't have been a delivery.
    const said = [deliveredOnOf(row.description), recorded].find(
      (d) => d && d <= invoiceDate
    );
    const first = shipped.first ?? said;
    if (!first) continue;
    const left = vatCutDay(spans, first);
    if (!left.inForce) continue;
    const last = shipped.last ?? said;
    const part = !last || !vatCutDay(spans, last).inForce;
    const day = part ? first : last;
    const sign = await signOf(doc, row, usual, day, spans, until);
    if (!sign) continue;
    cut ??= left;
    const facts = {
      line,
      item: String(row.item ?? ''),
      tax: usual,
      day,
      of: shipped.first ? ('shipment' as const) : ('stated' as const),
      part,
      sign,
    };
    lines.push({
      ...facts,
      words: wordsOf(facts, left.through, Boolean(asOf)),
    });
  }
  return cut
    ? {
        invoiceDate,
        through: cut.through,
        basis: cut.basis,
        issued: Boolean(doc.invoiceNumber),
        lines,
        message: messageOf(doc, lines, cut.through),
      }
    : null;
}

/** `{ vatCutLeft }` for the draft's own page; else nothing. */
export async function withVatCutLeft(
  doc: Doc
): Promise<{ vatCutLeft?: VatCutLeft }> {
  const left = await vatCutLeft(doc);
  return left ? { vatCutLeft: left } : {};
}
