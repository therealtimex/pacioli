/**
 * The till receipt (#21, lead's POS decision 5; tools-task r8): an 80 mm
 * receipt from a till sale's invoice draft.
 *
 * - It shows the draft's own number (the one that posts), the session, the
 *   date and the lines as signed.
 * - No "DRAFT" watermark, and it never claims to be a tax or VAT invoice:
 *   the title is "Receipt", and a line says it is not one (ui-dev's agreed
 *   wording, en/vi/pl). In Vietnam a line says the VAT invoice (e-invoice)
 *   is issued separately.
 * - Amounts in the company's number format (numberFormat.ts), Latin digits.
 * - #120 SG6b-1: a GST-registered Singapore company's receipt (its model's
 *   `sg`, sgReceipt.ts) labels its tax ID "UEN: …" in every language and
 *   adds the GST registration number under it, marks each line of a mixed
 *   sale (small, in black, after "qty × price"; #120 SG9a: "9% SRLVG",
 *   "Customer accounting SRCA-S"), names the GST row by rate
 *   (with its base on a mixed sale), and says "Price Payable includes GST"
 *   under the total when the model says so. Every other receipt is drawn as
 *   before.
 * - The core's default unit ("Unit") prints in the receipt's language, as
 *   the screen shows it (`till.unit.Unit`); other units as stored.
 *
 * The model holds stored strings only, as the print model does; the
 * renderer lays them out on one continuous 80 mm page as tall as the
 * receipt, and computes nothing. Fonts as for every print: Noto Sans, a
 * fallback from `<data>/fonts` for other scripts, else FONT_MISSING.
 */
import fontkit from '@pdf-lib/fontkit';
import path from 'path';
import { PDFDocument, PDFFont, rgb } from 'pdf-lib';
import { wallClockIn } from 'models/companyTimeZone';
import { AgentToolError } from '../errors';
import { PRINT_LANGUAGES, PrintLanguage, printLanguage } from './language';
import {
  AmountStyle,
  formatAmount,
  formatQuantity,
  rateText,
} from './numberFormat';
import type { SgReceipt, SgReceiptLine } from './sgReceipt';
import {
  BOLD,
  BUNDLED_FONT_DIR,
  fontkitFont,
  FontkitFont,
  nfc,
  planFontsFor,
  REGULAR,
  RenderedPdf,
  RenderOptions,
  embedPdfFont,
  savePdf,
} from './pdfEngine';

export const RECEIPT_LANGUAGES = PRINT_LANGUAGES;
export type ReceiptLanguage = PrintLanguage;

export interface ReceiptLine {
  itemName: string;
  /** Issue 464, on a return: the batch the goods came back into. */
  batch?: string;
  quantity: string;
  unit: string;
  rate: string;
  /**
   * The line's discount amount, "0" when none: a magnitude. Issue 120
   * (L43): drawn as coming off ("-20.00") on a sale, and without a minus
   * on a refund, where it gives part of the refund back.
   */
  discount: string;
  /**
   * Print sweep 2 (the lead's S3-1 decision, 12-14): the sale's discount
   * is after tax, so the line's discount carries the tax on it; its row
   * says so ("Discount incl. tax"). The Discount row under the lines is
   * unchanged. Absent or false: a discount before tax, or none.
   */
  discountIncludesTax?: boolean;
  amount: string;
}

export interface ReceiptModel {
  language: ReceiptLanguage;
  /** 91b v3: the tax id's label, by the company's country. */
  taxIdLabel?: string;
  company: { name: string; address: string[]; taxId: string | null };
  /** The invoice draft's own name: the number that posts. */
  number: string;
  session: string;
  till: string;
  /**
   * When the sale was made: an instant, ISO 8601 in UTC (`…Z`), or its
   * date only (`YYYY-MM-DD`) when no time is stored. #84 (lead core2 r105
   * item 3): before, the machine's wall clock with no zone.
   */
  at: string;
  /**
   * #84: the company's IANA zone; the receipt prints `at` in it, named
   * (`2026-12-07 23:30 Asia/Ho_Chi_Minh`). Absent: `at` printed as given.
   */
  timeZone?: string;
  customer: string;
  currency: string;
  lines: ReceiptLine[];
  netTotal: string;
  /** A magnitude, drawn as a line's discount is (issue 120, L43). */
  discountTotal: string;
  taxTotal: string;
  grandTotal: string;
  /** Cash as tendered. */
  payments: { method: string; amount: string }[];
  change: string;
  coupon: { code: string } | null;
  /** `worth`: what they are worth with tax, where that isn't `amount`. */
  loyaltyRedeemed: { points: string; amount: string; worth?: string } | null;
  /** #201 part 2: the points a return gives back. */
  loyaltyReturned?: { points: string; amount: string; worth?: string } | null;
  isReturn: boolean;
  /** Vietnam: the VAT invoice (e-invoice) is issued separately. */
  vatInvoiceFollows: boolean;
  numberStyle: AmountStyle;
  /**
   * #120 SG6b-1: a GST-registered Singapore company's receipt only
   * (sgReceipt.ts); absent from every other receipt.
   */
  sg?: SgReceipt;
}

type Labels = {
  title: string;
  returnTitle: string;
  number: string;
  batch: string;
  session: string;
  sessionOnly: string;
  customer: string;
  taxId: string;
  net: string;
  discount: string;
  /** Print sweep 2 (S3-1): a line's discount after tax (ReceiptLine). */
  discountInclTax: string;
  /**
   * The same on a GST-registered Singapore company's receipt, which names
   * the tax GST (the lead, 12-14).
   */
  discountInclGst: string;
  tax: string;
  coupon: string;
  loyalty: string;
  /** The same, where the row's amount isn't what the points are worth. */
  loyaltyWorth: string;
  /** #201 part 2: the points a return gives back. */
  loyaltyBack: string;
  loyaltyBackWorth: string;
  total: string;
  change: string;
  notInvoice: string;
  vatFollows: string;
  thanks: string;
  /** The core's default unit ("Unit"), as the screen words it. */
  unit: string;
  gstRegNo: string;
  uen: string;
  priceIncludesGst: string;
  gstAlone: string;
  gstWithBase: string;
  markRated: string;
  markExempt: string;
  markOutOfScope: string;
  /** #120 SG9a: an SRCA-S line's mark. */
  markCustomerAccounting: string;
  markNone: string;
};

/**
 * ui-dev's wording (spike/ui-21 9b9248ae, `till.receipt.*`), the agreed
 * one; `taxId` and `coupon` are added here. #120 SG6b-1: `unit` is the
 * screen's `till.unit.Unit`; the GST words are the Singapore lane's (IRAS's
 * terms stay English in every language; the kind words are the A4 tax
 * invoice's, pdfEngine.ts A4_LABELS `sg`).
 */
export const RECEIPT_LABELS: Record<ReceiptLanguage, Labels> = {
  en: {
    title: 'Receipt',
    returnTitle: 'Refund receipt',
    number: 'No. {number}',
    batch: 'Batch {batch}',
    session: 'session {session}, {till}',
    sessionOnly: 'session {session}',
    customer: 'Customer: {customer}',
    taxId: 'Tax ID: {taxId}',
    net: 'Before tax',
    discount: 'Discount',
    discountInclTax: 'Discount incl. tax',
    discountInclGst: 'Discount incl. GST',
    tax: 'Tax',
    coupon: 'Coupon {code}',
    loyalty: 'Loyalty points ({points})',
    loyaltyWorth: 'Loyalty points ({points}, worth {worth} with tax)',
    loyaltyBack: 'Loyalty points given back ({points})',
    loyaltyBackWorth:
      'Loyalty points given back ({points}, worth {worth} with tax)',
    total: 'Total',
    change: 'Change',
    notInvoice: 'This receipt is not a tax invoice.',
    vatFollows: 'The VAT invoice (e-invoice) is issued separately.',
    thanks: 'Thank you.',
    unit: 'pcs',
    gstRegNo: 'GST Reg. No.: {number}',
    uen: 'UEN: {uen}',
    priceIncludesGst: 'Price Payable includes GST',
    gstAlone: 'GST {rate}%',
    gstWithBase: 'GST {rate}% on {base}',
    markRated: '{rate}% {code}',
    markExempt: 'Exempt {code}',
    markOutOfScope: 'Out of scope {code}',
    markCustomerAccounting: 'Customer accounting {code}',
    markNone: 'no GST code',
  },
  vi: {
    title: 'Biên nhận bán hàng',
    returnTitle: 'Biên nhận hoàn tiền',
    number: 'Số {number}',
    batch: 'Lô {batch}',
    session: 'ca {session}, {till}',
    sessionOnly: 'ca {session}',
    customer: 'Khách hàng: {customer}',
    taxId: 'MST: {taxId}',
    net: 'Trước thuế',
    discount: 'Chiết khấu',
    discountInclTax: 'Chiết khấu đã gồm thuế',
    discountInclGst: 'Chiết khấu đã gồm GST',
    tax: 'Thuế',
    coupon: 'Mã giảm giá {code}',
    loyalty: 'Điểm thưởng ({points})',
    loyaltyWorth: 'Điểm thưởng ({points}, trị giá {worth} gồm thuế)',
    loyaltyBack: 'Điểm thưởng hoàn lại ({points})',
    loyaltyBackWorth:
      'Điểm thưởng hoàn lại ({points}, trị giá {worth} gồm thuế)',
    total: 'Tổng cộng',
    change: 'Tiền thối',
    notInvoice: 'Biên nhận này không phải là hóa đơn.',
    vatFollows: 'Hóa đơn GTGT (hóa đơn điện tử) được xuất riêng.',
    thanks: 'Cảm ơn quý khách.',
    unit: 'cái',
    gstRegNo: 'GST Reg. No.: {number}',
    uen: 'UEN: {uen}',
    priceIncludesGst: 'Price Payable includes GST',
    gstAlone: 'GST {rate}%',
    gstWithBase: 'GST {rate}% trên {base}',
    markRated: '{rate}% {code}',
    markExempt: 'Miễn thuế {code}',
    markOutOfScope: 'Ngoài phạm vi {code}',
    markCustomerAccounting: 'Bên mua kê khai {code}',
    markNone: 'chưa có mã GST',
  },
  pl: {
    title: 'Potwierdzenie sprzedaży',
    returnTitle: 'Potwierdzenie zwrotu',
    number: 'Nr {number}',
    batch: 'Partia {batch}',
    session: 'zmiana {session}, {till}',
    sessionOnly: 'zmiana {session}',
    customer: 'Klient: {customer}',
    taxId: 'NIP: {taxId}',
    net: 'Netto',
    discount: 'Rabat',
    discountInclTax: 'Rabat z podatkiem',
    discountInclGst: 'Rabat z GST',
    tax: 'Podatek',
    coupon: 'Kupon {code}',
    loyalty: 'Punkty lojalnościowe ({points})',
    loyaltyWorth: 'Punkty lojalnościowe ({points}, warte {worth} z podatkiem)',
    loyaltyBack: 'Zwrócone punkty lojalnościowe ({points})',
    loyaltyBackWorth:
      'Zwrócone punkty lojalnościowe ({points}, warte {worth} z podatkiem)',
    total: 'Razem',
    change: 'Reszta',
    notInvoice:
      'To potwierdzenie nie jest fakturą VAT ani paragonem fiskalnym.',
    vatFollows: 'Faktura VAT (e-faktura) jest wystawiana osobno.',
    thanks: 'Dziękujemy.',
    unit: 'szt.',
    gstRegNo: 'GST Reg. No.: {number}',
    uen: 'UEN: {uen}',
    priceIncludesGst: 'Price Payable includes GST',
    gstAlone: 'GST {rate}%',
    gstWithBase: 'GST {rate}% od {base}',
    markRated: '{rate}% {code}',
    markExempt: 'Zwolnione {code}',
    markOutOfScope: 'Poza zakresem {code}',
    markCustomerAccounting: 'Rozliczenie przez nabywcę {code}',
    markNone: 'bez kodu GST',
  },
};

/** The receipt's language: the one asked for, else the company country's. */
export const receiptLanguage = printLanguage;

/**
 * The core's default item unit (schemas/app/Item.json): printed in the
 * receipt's words (`unit`), as ui/src/lib/till.ts `unitLabel` shows it.
 */
export const DEFAULT_UNIT = 'Unit';

const fill = (template: string, values: Record<string, string>) =>
  template.replace(/\{(\w+)\}/g, (_, k: string) => values[k] ?? '');

const isZero = (v: string) => /^-?0*(\.0*)?$/.test(v.trim());
const negate = (v: string) =>
  v.trim().startsWith('-') ? v.trim().slice(1) : `-${v.trim()}`;

/**
 * #84 (Product/UX S4, tools r125): a zone's name for people on a printed
 * receipt, as the pages show it (ui/src/lib/zone.ts `zoneLabel` with the
 * locales' `zone.city.*`): the language's own name, else the IANA name's
 * last part with spaces; "UTC" for UTC; an Etc/ zone as given. The table
 * is the locales' own, copied (the server doesn't load the UI's files);
 * ui/tests/testApprovalUi (tools r125) pins that they stay the same.
 */
export const ZONE_CITIES: Readonly<
  Record<PrintLanguage, Readonly<Record<string, string>>>
> = {
  en: {
    'Asia/Ho_Chi_Minh': 'Ho Chi Minh',
    'Asia/Saigon': 'Ho Chi Minh',
    'Asia/Kolkata': 'Kolkata',
    'Asia/Calcutta': 'Kolkata',
    'Asia/Tokyo': 'Tokyo',
    'Asia/Shanghai': 'Shanghai',
    'Asia/Singapore': 'Singapore',
    'Europe/Zurich': 'Zurich',
    'Europe/Warsaw': 'Warsaw',
    'Europe/London': 'London',
    'Europe/Paris': 'Paris',
    'America/New_York': 'New York',
    'America/Los_Angeles': 'Los Angeles',
  },
  vi: {
    'Asia/Ho_Chi_Minh': 'Việt Nam',
    'Asia/Saigon': 'Việt Nam',
    'Asia/Kolkata': 'Kolkata',
    'Asia/Calcutta': 'Kolkata',
    'Asia/Tokyo': 'Tokyo',
    'Asia/Shanghai': 'Thượng Hải',
    'Asia/Singapore': 'Singapore',
    'Europe/Zurich': 'Zurich',
    'Europe/Warsaw': 'Warsaw',
    'Europe/London': 'Luân Đôn',
    'Europe/Paris': 'Paris',
    'America/New_York': 'New York',
    'America/Los_Angeles': 'Los Angeles',
  },
  pl: {
    'Asia/Ho_Chi_Minh': 'Ho Chi Minh',
    'Asia/Saigon': 'Ho Chi Minh',
    'Asia/Kolkata': 'Kalkuta',
    'Asia/Calcutta': 'Kalkuta',
    'Asia/Tokyo': 'Tokio',
    'Asia/Shanghai': 'Szanghaj',
    'Asia/Singapore': 'Singapur',
    'Europe/Zurich': 'Zurych',
    'Europe/Warsaw': 'Warszawa',
    'Europe/London': 'Londyn',
    'Europe/Paris': 'Paryż',
    'America/New_York': 'Nowy Jork',
    'America/Los_Angeles': 'Los Angeles',
  },
};

export function printZoneLabel(zone: string, language: PrintLanguage): string {
  const own = ZONE_CITIES[language][zone] ?? ZONE_CITIES.en[zone];
  if (own) return own;
  if (/^(Etc\/)?(UTC|UCT|Universal|Zulu)$/i.test(zone)) return 'UTC';
  if (/^Etc\//i.test(zone)) return zone;
  return (zone.split('/').pop() ?? zone).replace(/_/g, ' ');
}

/** "2026-07-15T14:32:05" → "2026-07-15 14:32" (as recorded, no zone shift). */
export function receiptTime(
  at: string,
  timeZone?: string,
  language: PrintLanguage = 'en'
): string {
  // #84 (lead core2 r105 item 3): an instant (it carries `Z` or an offset)
  // in the company's zone, the zone named, so nobody reads it as theirs.
  if (
    timeZone &&
    /T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i.test(at)
  ) {
    const d = new Date(at);
    if (!Number.isNaN(d.getTime())) {
      const wall = wallClockIn(d, timeZone);
      // tools r125 (Product/UX S4 on #84): named as the pages do,
      // "(Los Angeles)", not the IANA id.
      return `${wall.slice(0, 10)} ${wall.slice(11, 16)} (${printZoneLabel(
        timeZone,
        language
      )})`;
    }
  }
  const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}))?/.exec(at);
  return m ? [m[1], m[2]].filter(Boolean).join(' ') : at;
}

/* ------------------------------------------------------------------ */
/* Layout                                                              */
/* ------------------------------------------------------------------ */

/** 80 mm, in points. */
export const RECEIPT_WIDTH = (80 / 25.4) * 72;
/** Above and below. */
const MARGIN = 10;
/**
 * Left and right, 4.6 mm (issue 203): many 80 mm printers print 72 mm and
 * leave 4 mm blank on each side, so nothing is drawn within 4.5 mm.
 */
const SIDE = 13;
const CONTENT = RECEIPT_WIDTH - 2 * SIDE;
const GREY = rgb(0.35, 0.35, 0.35);
/**
 * #120 SG6b-1: a line's GST mark, smaller than its row's (8); in black,
 * as an 80 mm printer may dither grey and print it faint.
 */
const MARK_SIZE = 7;

type Op =
  | {
      kind: 'text';
      text: string;
      x: number;
      y: number;
      size: number;
      bold: boolean;
      grey: boolean;
    }
  | { kind: 'rule'; y: number };

class ReceiptLayout {
  ops: Op[] = [];
  /** Distance from the top, growing downwards. */
  y = MARGIN;
  texts: string[] = [];
  constructor(
    private regular: PDFFont,
    private bold: PDFFont,
    private coverage: FontkitFont
  ) {}

  width(text: string, size: number, bold = false) {
    return (bold ? this.bold : this.regular).widthOfTextAtSize(nfc(text), size);
  }

  private check(text: string) {
    const missing = [...text].filter(
      (ch) =>
        ch.codePointAt(0)! >= 0x20 &&
        !/\s/.test(ch) &&
        !this.coverage.hasGlyphForCodePoint(ch.codePointAt(0)!)
    );
    if (missing.length)
      throw new AgentToolError(
        'VALIDATION_ERROR',
        `the receipt would show "${text}" with characters its font cannot draw (${[
          ...new Set(missing),
        ].join(' ')}); a PDF is never made with blank boxes`,
        { printCode: 'FONT_MISSING', characters: [...new Set(missing)], text }
      );
  }

  /** A word wider than the line, such as a long code, in parts that fit. */
  private broken(word: string, size: number, max: number, bold: boolean) {
    if (!word.trim() || this.width(word, size, bold) <= max) return [word];
    const out: string[] = [];
    let part = '';
    // A letter keeps its combining marks.
    for (const letter of word.match(/\P{M}\p{M}*|\p{M}+/gu) ?? [word]) {
      if (part && this.width(part + letter, size, bold) > max) {
        out.push(part);
        part = letter;
      } else part += letter;
    }
    return [...out, part];
  }

  wrap(text: string, size: number, max: number, bold = false): string[] {
    text = nfc(text);
    const out: string[] = [];
    let line = '';
    const words = text
      .split(/(\s+)/)
      .flatMap((w) => this.broken(w, size, max, bold));
    for (const word of words) {
      const next = line + word;
      if (line && this.width(next.trimEnd(), size, bold) > max) {
        out.push(line.trimEnd());
        line = word.trimStart();
      } else line = next;
    }
    out.push(line.trimEnd());
    return out;
  }

  private put(
    text: string,
    x: number,
    size: number,
    bold: boolean,
    grey = false
  ) {
    text = nfc(text);
    this.check(text);
    this.ops.push({
      kind: 'text',
      text,
      x,
      y: this.y,
      size,
      bold,
      grey,
    });
    this.texts.push(text);
  }

  /** A wrapped paragraph, left or centred. */
  para(
    text: string,
    opts: {
      size?: number;
      bold?: boolean;
      center?: boolean;
      grey?: boolean;
    } = {}
  ) {
    const size = opts.size ?? 8;
    for (const part of this.wrap(text, size, CONTENT, opts.bold)) {
      this.y += size + 2;
      const w = this.width(part, size, opts.bold);
      this.put(
        part,
        opts.center ? SIDE + (CONTENT - w) / 2 : SIDE,
        size,
        Boolean(opts.bold),
        opts.grey
      );
    }
  }

  /**
   * A label on the left and an amount on the right, on one line. #120
   * SG6b-1: `mark`, small, after the label's last line (on a line
   * of its own under it when it doesn't fit), so the amounts stay in one
   * right-hand column.
   */
  row(
    left: string,
    right: string,
    opts: { size?: number; bold?: boolean; indent?: number; mark?: string } = {}
  ) {
    const size = opts.size ?? 8;
    const bold = Boolean(opts.bold);
    const indent = opts.indent ?? 0;
    const rw = this.width(right, size, bold);
    const max = CONTENT - indent - rw - 6;
    const parts = this.wrap(left, size, max, bold);
    let markBelow = false;
    parts.forEach((part, i) => {
      this.y += size + 2;
      this.put(part, SIDE + indent, size, bold);
      if (i === parts.length - 1) {
        if (opts.mark) {
          const x = SIDE + indent + this.width(`${part} `, size, bold);
          if (x + this.width(opts.mark, MARK_SIZE) <= SIDE + indent + max)
            this.put(opts.mark, x, MARK_SIZE, false);
          else markBelow = true;
        }
        this.put(right, SIDE + CONTENT - rw, size, bold);
      }
    });
    if (opts.mark && markBelow)
      for (const part of this.wrap(opts.mark, MARK_SIZE, max)) {
        this.y += MARK_SIZE + 2;
        this.put(part, SIDE + indent, MARK_SIZE, false);
      }
  }

  gap(points = 4) {
    this.y += points;
  }

  rule() {
    this.y += 5;
    this.ops.push({ kind: 'rule', y: this.y });
    this.y += 1;
  }
}

/**
 * #120 SG6b-1: a line's GST mark, in the receipt's words; sweep-3a: its
 * rate in the paper's number style.
 */
function markOf(line: SgReceiptLine, t: Labels, style: AmountStyle): string {
  switch (line.kind) {
    case 'standard':
    case 'zero':
      return fill(t.markRated, {
        rate: rateText(line.rate ?? '0', style),
        code: line.code ?? '',
      });
    case 'exempt':
      return fill(t.markExempt, { code: line.code ?? '' });
    case 'outOfScope':
      return fill(t.markOutOfScope, { code: line.code ?? '' });
    case 'customerAccounting':
      return fill(t.markCustomerAccounting, { code: line.code ?? '' });
    default:
      return t.markNone;
  }
}

function lay(m: ReceiptModel, l: ReceiptLayout) {
  const t = RECEIPT_LABELS[m.language];
  const amount = (v: string) => formatAmount(v, m.numberStyle);
  /**
   * Issue 120 (L43): a discount (a magnitude in the model) comes off a
   * sale, "-40.00"; on a refund it gives part of the refund back, so it is
   * drawn without a minus and the rows add up as read: -400.00, 40.00,
   * -36.00, total -396.00.
   */
  const off = (v: string) => (m.isReturn ? amount(v) : amount(negate(v)));
  const unit = (u: string) => (u === DEFAULT_UNIT ? t.unit : u);
  const sg = m.sg ?? null;

  for (const part of [m.company.name])
    l.para(part, { size: 10, bold: true, center: true });
  for (const line of m.company.address) l.para(line, { center: true });
  // #120 SG6b-1: a GST-registered Singapore company's tax ID is "UEN: …"
  // in every language, so it isn't read as the GST number under it.
  if (m.company.taxId)
    l.para(
      sg
        ? fill(t.uen, { uen: m.company.taxId })
        : m.taxIdLabel
        ? `${m.taxIdLabel}: ${m.company.taxId}`
        : fill(t.taxId, { taxId: m.company.taxId }),
      { center: true }
    );
  if (sg)
    l.para(fill(t.gstRegNo, { number: sg.gstRegistrationNumber }), {
      center: true,
    });
  l.gap(6);
  l.para(m.isReturn ? t.returnTitle : t.title, {
    size: 11,
    bold: true,
    center: true,
  });
  l.para(fill(t.number, { number: m.number }), { center: true, bold: true });
  l.para(receiptTime(m.at, m.timeZone, m.language), { center: true });
  l.para(
    fill(m.till ? t.session : t.sessionOnly, {
      session: m.session,
      till: m.till,
    }),
    {
      center: true,
      grey: true,
    }
  );
  l.para(fill(t.customer, { customer: m.customer }));
  l.rule();

  m.lines.forEach((line, i) => {
    l.para(line.itemName, { bold: true });
    if (line.batch)
      l.para(fill(t.batch, { batch: line.batch }), { grey: true });
    const own = sg?.mixed ? sg.lines[i] : undefined;
    l.row(
      `${formatQuantity(Number(line.quantity), m.numberStyle)} ${unit(
        line.unit
      )} × ${amount(line.rate)}`,
      amount(line.amount),
      {
        indent: 6,
        ...(own ? { mark: `· ${markOf(own, t, m.numberStyle)}` } : {}),
      }
    );
    if (!isZero(line.discount))
      l.row(
        !line.discountIncludesTax
          ? t.discount
          : sg
          ? t.discountInclGst
          : t.discountInclTax,
        off(line.discount),
        { indent: 6 }
      );
  });
  l.rule();

  l.row(t.net, amount(m.netTotal));
  if (!isZero(m.discountTotal)) l.row(t.discount, off(m.discountTotal));
  if (m.coupon) l.row(fill(t.coupon, { code: m.coupon.code }), '');
  if (sg && sg.gst.length)
    for (const g of sg.gst)
      l.row(
        g.base === null
          ? fill(t.gstAlone, { rate: rateText(g.rate, m.numberStyle) })
          : fill(t.gstWithBase, {
              rate: rateText(g.rate, m.numberStyle),
              base: amount(g.base),
            }),
        amount(g.amount)
      );
  else if (!isZero(m.taxTotal)) l.row(t.tax, amount(m.taxTotal));
  if (m.loyaltyRedeemed)
    l.row(
      fill(m.loyaltyRedeemed.worth ? t.loyaltyWorth : t.loyalty, {
        points: formatQuantity(Number(m.loyaltyRedeemed.points), m.numberStyle),
        worth: amount(m.loyaltyRedeemed.worth ?? m.loyaltyRedeemed.amount),
      }),
      amount(negate(m.loyaltyRedeemed.amount))
    );
  if (m.loyaltyReturned)
    l.row(
      fill(m.loyaltyReturned.worth ? t.loyaltyBackWorth : t.loyaltyBack, {
        points: formatQuantity(Number(m.loyaltyReturned.points), m.numberStyle),
        worth: amount(m.loyaltyReturned.worth ?? m.loyaltyReturned.amount),
      }),
      amount(m.loyaltyReturned.amount)
    );
  l.gap(2);
  l.row(`${t.total} (${m.currency})`, amount(m.grandTotal), {
    size: 10,
    bold: true,
  });
  if (sg?.priceIncludesGst) l.para(t.priceIncludesGst);
  l.gap(2);
  for (const p of m.payments) l.row(p.method, amount(p.amount));
  if (!isZero(m.change)) l.row(t.change, amount(m.change));
  l.rule();

  l.para(t.notInvoice, { center: true, bold: true });
  if (m.vatInvoiceFollows) l.para(t.vatFollows, { center: true });
  l.gap(4);
  l.para(t.thanks, { center: true });
}

/** Every string the receipt draws, with where it comes from (for fonts). */
function receiptTexts(m: ReceiptModel) {
  const t = RECEIPT_LABELS[m.language];
  const out: { text: string; field: string }[] = [
    { text: m.company.name, field: 'company.name' },
    ...m.company.address.map((a, i) => ({
      text: a,
      field: `company.address[${i}]`,
    })),
    { text: m.company.taxId ?? '', field: 'company.taxId' },
    {
      text: m.sg?.gstRegistrationNumber ?? '',
      field: 'sg.gstRegistrationNumber',
    },
    { text: m.number, field: 'number' },
    { text: m.session, field: 'session' },
    { text: m.till, field: 'till' },
    { text: m.customer, field: 'customer' },
    { text: m.currency, field: 'currency' },
    { text: m.coupon?.code ?? '', field: 'coupon.code' },
    ...m.lines.flatMap((l, i) => [
      { text: l.itemName, field: `lines[${i}].itemName` },
      { text: l.unit, field: `lines[${i}].unit` },
    ]),
    ...m.payments.map((p, i) => ({
      text: p.method,
      field: `payments[${i}].method`,
    })),
    ...Object.values(t).map((text) => ({ text, field: 'labels' })),
  ];
  return out.filter((x) => x.text);
}

/** The receipt as an 80 mm PDF: one page, as tall as its content. */
export async function renderReceipt(
  m: ReceiptModel,
  options: RenderOptions = {}
): Promise<RenderedPdf> {
  const fallback = planFontsFor(receiptTexts(m), options.fontDirs ?? []);
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const t = RECEIPT_LABELS[m.language];
  pdf.setTitle(`${m.isReturn ? t.returnTitle : t.title} ${m.number}`);
  pdf.setProducer('Pacioli');
  pdf.setCreator('Pacioli');
  const embed = (file: string) => embedPdfFont(pdf, file);
  const regularFile = fallback ?? path.join(BUNDLED_FONT_DIR, REGULAR);
  const boldFile = fallback ?? path.join(BUNDLED_FONT_DIR, BOLD);
  const regular = await embed(regularFile);
  const bold = boldFile === regularFile ? regular : await embed(boldFile);
  const layout = new ReceiptLayout(
    regular,
    bold,
    fontkitFont(regularFile) ??
      fontkitFont(path.join(BUNDLED_FONT_DIR, REGULAR))!
  );
  lay(m, layout);

  const height = Math.max(layout.y + MARGIN + 4, 120);
  const page = pdf.addPage([RECEIPT_WIDTH, height]);
  for (const op of layout.ops) {
    if (op.kind === 'rule') {
      page.drawLine({
        start: { x: SIDE, y: height - op.y },
        end: { x: RECEIPT_WIDTH - SIDE, y: height - op.y },
        thickness: 0.5,
        dashArray: [2, 2],
        color: GREY,
      });
    } else {
      page.drawText(op.text, {
        x: op.x,
        y: height - op.y,
        size: op.size,
        font: op.bold ? bold : regular,
        color: op.grey ? GREY : rgb(0, 0, 0),
      });
    }
  }
  const bytes = await savePdf(pdf, options.copy, m.language);
  return {
    bytes,
    pages: 1,
    texts: layout.texts,
    fonts: [...new Set([regularFile, boldFile])].map((f) => path.basename(f)),
  };
}
