/**
 * The PDF engine (#6): draws a print model (printModel.ts) as an A4 PDF.
 *
 * Lead's choice (tools-task r5): pdf-lib with @pdf-lib/fontkit, behind the
 * `PdfEngine` interface so another engine (a browser) can be added later
 * without touching the print model. The engine only lays out the model's
 * strings: it never computes an amount.
 *
 * Fonts. Noto Sans Regular and Bold are bundled (./fonts, SIL Open Font
 * License 1.1, see OFL.txt there; not AGPL). They cover Latin, Vietnamese,
 * Greek and Cyrillic. For other scripts (Japanese, Chinese, Korean, …) the
 * engine looks for a TrueType font in the data directory's `fonts/` folder
 * that has the glyphs. With none, it refuses the document, naming the
 * characters and the font to add: it never prints blank boxes.
 */
import fontkit from '@pdf-lib/fontkit';
import fs from 'fs';
import path from 'path';
import {
  PDFDict,
  PDFDocument,
  PDFFont,
  PDFName,
  PDFPage,
  PDFRawStream,
  PDFRef,
  decodePDFRawStream,
  degrees,
  rgb,
} from 'pdf-lib';
import { AgentToolError } from '../errors';
import { formatAmount, formatQuantity } from './numberFormat';
import { PrintLanguage } from './language';
import { PrintModel, PrintParty } from './printModel';

export interface RenderOptions {
  /** Folders to look in for extra fonts (`<data>/fonts`). */
  fontDirs?: string[];
}

export interface RenderedPdf {
  bytes: Uint8Array;
  pages: number;
  /** Every string drawn, in order: what the PDF shows (for checks). */
  texts: string[];
  /**
   * core2 r136b: where each string was drawn (page, x, baseline y, width),
   * so a check can see that nothing on a line overlaps. Forms only.
   */
  runs?: { text: string; page: number; x: number; y: number; width: number }[];
  /** The fonts used, by file name. */
  fonts: string[];
}

export interface PdfEngine {
  id: string;
  render(model: PrintModel, options?: RenderOptions): Promise<RenderedPdf>;
}

export const BUNDLED_FONT_DIR = path.join(__dirname, 'fonts');

/**
 * Text composed (NFC) before it is measured, wrapped, checked or drawn
 * (verifier-2 r24): pdf-lib does not position combining marks, so a name
 * typed decomposed (Unikey's "Unicode tổ hợp") would print its accents
 * beside the letters. Every Vietnamese letter has a precomposed form.
 */
export const nfc = (text: string) => text.normalize('NFC');
export const REGULAR = 'NotoSans-Regular.ttf';
export const BOLD = 'NotoSans-Bold.ttf';

/**
 * The text a PDF copies and searches (tools r144, the bookkeeper's v0.4.8
 * check: "Tiền Việt Nam" pasted as nonsense). Two faults in pdf-lib 1.17's
 * font embedding, both fixed here for every renderer:
 *
 * - **Its ToUnicode map is one `bfchar` block of every glyph.** The PDF
 *   format allows at most 100 entries in a block (ISO 32000-1 §9.10.3), and
 *   a strict reader (Preview, Acrobat) drops a map that breaks it, so a page
 *   with over 100 distinct glyphs copies as glyph numbers. `savePdf`
 *   rewrites each map in blocks of 100 and leaves out the empty entries
 *   pdf-lib writes for a glyph with no character (`<0012> <>`).
 * - **The bundled Noto Sans's `ccmp` splits the dot-below letters** (ẹ, ị,
 *   ọ, ụ, ỵ …) into a letter and a combining dot whose map entry is wrong
 *   ("ẹ" copied as "e8"). Text is composed (NFC) before it's drawn and Noto
 *   has every precomposed Vietnamese and Polish letter, so `embedPdfFont`
 *   turns `ccmp` off for the bundled font; a font from the data directory
 *   (another script) keeps its own shaping.
 */
export const TO_UNICODE_BLOCK = 100;

/** A ToUnicode CMap's `bfchar` entries in blocks of at most 100. */
export function toUnicodeInBlocks(cmap: string): string {
  const m = /\d+ beginbfchar\n([\s\S]*?)\nendbfchar/.exec(cmap);
  if (!m) return cmap;
  const rows = m[1]
    .split('\n')
    .map((r) => r.trim())
    .filter((r) => r && !/<>\s*$/.test(r));
  const blocks: string[] = [];
  for (let i = 0; i < rows.length; i += TO_UNICODE_BLOCK) {
    const part = rows.slice(i, i + TO_UNICODE_BLOCK);
    blocks.push(`${part.length} beginbfchar\n${part.join('\n')}\nendbfchar`);
  }
  return cmap.replace(m[0], blocks.join('\n'));
}

/** A font embedded for drawing: subset; the bundled one without `ccmp`. */
export function embedPdfFont(pdf: PDFDocument, file: string) {
  const bundled =
    path.dirname(path.resolve(file)) === path.resolve(BUNDLED_FONT_DIR);
  return pdf.embedFont(fs.readFileSync(file), {
    subset: true,
    ...(bundled ? { features: { ccmp: false } } : {}),
  });
}

/** The PDF's bytes, its fonts' ToUnicode maps in blocks (see above). */
export async function savePdf(pdf: PDFDocument): Promise<Uint8Array> {
  // Fonts are embedded (and their maps written) on flush; fix the maps,
  // then save: a flushed font isn't embedded again.
  await pdf.flush();
  const context = pdf.context;
  for (const [, obj] of context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFDict)) continue;
    const ref = obj.get(PDFName.of('ToUnicode'));
    if (!(ref instanceof PDFRef)) continue;
    const stream = context.lookup(ref);
    if (!(stream instanceof PDFRawStream)) continue;
    const text = Buffer.from(decodePDFRawStream(stream).decode()).toString(
      'latin1'
    );
    const fixed = toUnicodeInBlocks(text);
    if (fixed !== text) context.assign(ref, context.flateStream(fixed));
  }
  return pdf.save({ useObjectStreams: false });
}

export type FontkitFont = { hasGlyphForCodePoint(cp: number): boolean };
const coverage = new Map<string, FontkitFont>();

export function fontkitFont(file: string): FontkitFont | null {
  if (!coverage.has(file)) {
    try {
      const f = fontkit.create(fs.readFileSync(file)) as unknown as FontkitFont;
      if (typeof f.hasGlyphForCodePoint !== 'function') return null;
      coverage.set(file, f);
    } catch {
      return null;
    }
  }
  return coverage.get(file) ?? null;
}

/* ------------------------------------------------------------------ */
/* #59: the labels, in the model's language                            */
/* ------------------------------------------------------------------ */

interface A4Labels {
  titles: Record<string, string>;
  date: string;
  due: string;
  status: string;
  statuses: Record<PrintModel['status'], string>;
  /** #47: an order's own status, its reason, dates and terms. */
  orderStatuses: Record<NonNullable<PrintModel['order']>['status'], string>;
  reason: string;
  expected: string;
  paymentTerms: string;
  days: string;
  currency: string;
  /** The currency with a foreign document's rate. */
  withRate: string;
  returns: string;
  vatSeries: string;
  vatNumber: string;
  vatDate: string;
  from: string;
  billTo: string;
  supplier: string;
  paidTo: string;
  receivedFrom: string;
  taxId: string;
  email: string;
  phone: string;
  item: string;
  qty: string;
  rate: string;
  amount: string;
  tax: string;
  /** A line entered in another unit: its stock figures under it. */
  entered: string;
  discount: string;
  netTotal: string;
  grandTotal: string;
  outstanding: string;
  /** #122 brief: a foreign-currency invoice's outstanding, in the company's currency. */
  outstandingIn: string;
  method: string;
  reference: string;
  cleared: string;
  settles: string;
  terms: string;
  watermarks: Record<'DRAFT' | 'CANCELLED', string>;
}

export const A4_LABELS: Record<PrintLanguage, A4Labels> = {
  en: {
    titles: {
      'Sales Invoice': 'Sales Invoice',
      'Purchase Invoice': 'Purchase Invoice',
      'Credit Note': 'Credit Note',
      'Debit Note': 'Debit Note',
      Payment: 'Payment',
      Receipt: 'Receipt',
      'Sales Order': 'Order Confirmation',
      'Purchase Order': 'Purchase Order',
    },
    date: 'Date',
    due: 'Due',
    status: 'Status',
    statuses: { submitted: 'Posted', draft: 'Draft', cancelled: 'Cancelled' },
    orderStatuses: {
      draft: 'Draft',
      confirmed: 'Confirmed',
      closed: 'Closed',
      cancelled: 'Cancelled',
    },
    reason: 'Reason',
    expected: 'Expected',
    paymentTerms: 'Payment terms',
    days: '{days} days',
    currency: 'Currency',
    withRate: '{currency} (rate {rate})',
    returns: 'Returns',
    vatSeries: 'VAT invoice series',
    vatNumber: 'VAT invoice number',
    vatDate: 'VAT invoice date',
    from: 'From',
    billTo: 'Bill to',
    supplier: 'Supplier',
    paidTo: 'Paid to',
    receivedFrom: 'Received from',
    taxId: 'Tax ID',
    email: 'Email',
    phone: 'Phone',
    item: 'Item',
    qty: 'Qty',
    rate: 'Rate',
    amount: 'Amount',
    tax: 'Tax',
    entered: '= {quantity} {unit} at {rate} (1 {entered} = {factor} {unit})',
    discount: 'Discount {amount}',
    netTotal: 'Net total',
    grandTotal: 'Grand total ({currency})',
    outstanding: 'Outstanding',
    outstandingIn: 'Still owed ({currency})',
    method: 'Method',
    reference: 'Reference',
    cleared: 'Cleared',
    settles: 'Settles',
    terms: 'Terms',
    watermarks: { DRAFT: 'DRAFT', CANCELLED: 'CANCELLED' },
  },
  vi: {
    titles: {
      'Sales Invoice': 'Hóa đơn bán hàng',
      'Purchase Invoice': 'Hóa đơn mua hàng',
      'Credit Note': 'Hàng bán trả lại',
      'Debit Note': 'Hàng mua trả lại',
      Payment: 'Phiếu chi',
      Receipt: 'Phiếu thu',
      'Sales Order': 'Xác nhận đơn hàng',
      'Purchase Order': 'Đơn đặt hàng',
    },
    date: 'Ngày',
    due: 'Hạn thanh toán',
    status: 'Trạng thái',
    statuses: {
      submitted: 'Đã ghi sổ',
      draft: 'Nháp',
      cancelled: 'Đã hủy',
    },
    orderStatuses: {
      draft: 'Nháp',
      confirmed: 'Đã xác nhận',
      closed: 'Đã đóng',
      cancelled: 'Đã hủy',
    },
    reason: 'Lý do',
    expected: 'Ngày giao dự kiến',
    paymentTerms: 'Thời hạn thanh toán',
    days: '{days} ngày',
    currency: 'Tiền tệ',
    withRate: '{currency} (tỷ giá {rate})',
    returns: 'Trả lại cho',
    vatSeries: 'Ký hiệu hóa đơn',
    vatNumber: 'Số hóa đơn',
    vatDate: 'Ngày hóa đơn',
    from: 'Đơn vị',
    billTo: 'Khách hàng',
    supplier: 'Nhà cung cấp',
    paidTo: 'Người nhận',
    receivedFrom: 'Người nộp',
    taxId: 'MST',
    email: 'Email',
    phone: 'Điện thoại',
    item: 'Hàng hóa, dịch vụ',
    qty: 'SL',
    rate: 'Đơn giá',
    amount: 'Thành tiền',
    tax: 'Thuế',
    entered: '= {quantity} {unit} giá {rate} (1 {entered} = {factor} {unit})',
    discount: 'Chiết khấu {amount}',
    netTotal: 'Cộng tiền hàng',
    grandTotal: 'Tổng cộng ({currency})',
    outstanding: 'Còn lại',
    outstandingIn: 'Còn phải thanh toán ({currency})',
    method: 'Hình thức',
    reference: 'Tham chiếu',
    cleared: 'Ngày đối chiếu',
    settles: 'Thanh toán cho',
    terms: 'Điều khoản',
    watermarks: { DRAFT: 'BẢN NHÁP', CANCELLED: 'ĐÃ HỦY' },
  },
  pl: {
    titles: {
      'Sales Invoice': 'Faktura sprzedaży',
      'Purchase Invoice': 'Faktura zakupu',
      'Credit Note': 'Korekta sprzedaży',
      'Debit Note': 'Korekta zakupu',
      Payment: 'Wypłata',
      Receipt: 'Wpłata',
      'Sales Order': 'Potwierdzenie zamówienia',
      'Purchase Order': 'Zamówienie zakupu',
    },
    date: 'Data',
    due: 'Termin płatności',
    status: 'Status',
    statuses: {
      submitted: 'Zaksięgowany',
      draft: 'Szkic',
      cancelled: 'Anulowany',
    },
    orderStatuses: {
      draft: 'Szkic',
      confirmed: 'Potwierdzone',
      closed: 'Zamknięte',
      cancelled: 'Anulowane',
    },
    reason: 'Powód',
    expected: 'Oczekiwana dostawa',
    paymentTerms: 'Termin płatności',
    days: '{days} dni',
    currency: 'Waluta',
    withRate: '{currency} (kurs {rate})',
    returns: 'Korekta do',
    vatSeries: 'Seria faktury VAT',
    vatNumber: 'Numer faktury VAT',
    vatDate: 'Data faktury VAT',
    from: 'Od',
    billTo: 'Nabywca',
    supplier: 'Dostawca',
    paidTo: 'Zapłacono dla',
    receivedFrom: 'Otrzymano od',
    taxId: 'NIP',
    email: 'E-mail',
    phone: 'Telefon',
    item: 'Pozycja',
    qty: 'Ilość',
    rate: 'Cena',
    amount: 'Wartość',
    tax: 'Podatek',
    entered: '= {quantity} {unit} po {rate} (1 {entered} = {factor} {unit})',
    discount: 'Rabat {amount}',
    netTotal: 'Razem netto',
    grandTotal: 'Razem brutto ({currency})',
    outstanding: 'Pozostało do zapłaty',
    outstandingIn: 'Pozostało do zapłaty ({currency})',
    method: 'Metoda',
    reference: 'Odniesienie',
    cleared: 'Data rozliczenia',
    settles: 'Rozlicza',
    terms: 'Warunki',
    watermarks: { DRAFT: 'SZKIC', CANCELLED: 'ANULOWANO' },
  },
};

const fillIn = (template: string, values: Record<string, string>) =>
  template.replace(/\{(\w+)\}/g, (_, k: string) => values[k] ?? '');

/** The labels for a model (en for a model from before #59). */
// 91b v3: the tax id's label is the company country's when the model has one.
const labelsOf = (m: PrintModel): A4Labels => {
  const t = A4_LABELS[m.language ?? 'en'];
  return m.taxIdLabel ? { ...t, taxId: m.taxIdLabel } : t;
};

/** Every label string a print in this language may draw. */
function labelTexts(t: A4Labels): string[] {
  const out: string[] = [];
  const walk = (v: unknown) =>
    typeof v === 'string'
      ? out.push(v.replace(/\{\w+\}/g, ''))
      : Object.values(v as object).forEach(walk);
  walk(t);
  return out;
}

/** All the strings a model prints, with where they come from. */
function modelTexts(m: PrintModel): { text: string; field: string }[] {
  const out: { text: string; field: string }[] = [];
  const add = (text: string | null | undefined, field: string) => {
    if (text) out.push({ text, field });
  };
  const party = (p: PrintParty | null, field: string) => {
    if (!p) return;
    add(p.name, `${field}.name`);
    add(p.taxId, `${field}.taxId`);
    add(p.taxIdLabel, `${field}.taxIdLabel`);
    add(p.email, `${field}.email`);
    add(p.phone, `${field}.phone`);
    p.address?.lines.forEach((l, i) => add(l, `${field}.address.lines[${i}]`));
  };
  add(m.name, 'name');
  party(m.company, 'company');
  party(m.party, 'party');
  m.lines.forEach((l, i) => {
    add(l.item, `lines[${i}].item`);
    add(l.description, `lines[${i}].description`);
    add(l.unit, `lines[${i}].unit`);
    add(l.tax, `lines[${i}].tax`);
  });
  m.taxes.forEach((t, i) => add(t.account, `taxes[${i}].account`));
  add(m.payment?.paymentMethod, 'payment.paymentMethod');
  add(m.payment?.referenceId, 'payment.referenceId');
  add(m.vatInvoice?.series, 'vatInvoice.series');
  add(m.vatInvoice?.number, 'vatInvoice.number');
  add(m.terms, 'terms');
  // #59: the labels in its language, so a fallback font must have them too.
  for (const text of labelTexts(labelsOf(m))) add(text, 'labels');
  return out;
}

/** Which font file to suggest for a character the bundled fonts lack. */
function suggestFont(cp: number): string {
  if ((cp >= 0x3040 && cp <= 0x30ff) || (cp >= 0x31f0 && cp <= 0x31ff))
    return 'NotoSansJP-Regular.ttf';
  if (
    (cp >= 0xac00 && cp <= 0xd7af) ||
    (cp >= 0x1100 && cp <= 0x11ff) ||
    (cp >= 0x3130 && cp <= 0x318f)
  )
    return 'NotoSansKR-Regular.ttf';
  if ((cp >= 0x3400 && cp <= 0x9fff) || (cp >= 0xf900 && cp <= 0xfaff))
    return 'NotoSansJP-Regular.ttf (Japanese) or NotoSansSC-Regular.ttf (Chinese)';
  return 'a TrueType font (.ttf) that has these characters';
}

function fontFiles(dirs: string[]): string[] {
  const files: string[] = [];
  for (const dir of dirs) {
    let names: string[] = [];
    try {
      names = fs.readdirSync(dir);
    } catch {
      continue;
    }
    for (const n of names.sort())
      if (/\.ttf$/i.test(n)) files.push(path.join(dir, n));
  }
  return files;
}

/**
 * The fallback font for the characters the bundled font lacks, or a
 * refusal naming them. Whitespace and controls never need a glyph.
 */
function planFonts(m: PrintModel, dirs: string[]): string | null {
  return planFontsFor(modelTexts(m), dirs);
}

/**
 * As planFonts, for any document's strings (the till receipt, #21): null
 * when the bundled font draws them all, else the fallback font file, else a
 * FONT_MISSING refusal naming the first field.
 */
export function planFontsFor(
  texts: { text: string; field: string }[],
  dirs: string[]
): string | null {
  const regular = fontkitFont(path.join(BUNDLED_FONT_DIR, REGULAR))!;
  const missing = new Map<number, string>();
  const all = new Set<number>();
  for (const { text: raw, field } of texts) {
    const text = nfc(raw);
    for (const ch of text) {
      const cp = ch.codePointAt(0)!;
      if (cp < 0x20 || /\s/.test(ch)) continue;
      all.add(cp);
      if (!regular.hasGlyphForCodePoint(cp) && !missing.has(cp))
        missing.set(cp, field);
    }
  }
  if (!missing.size) return null;
  // The fallback then draws the whole document, so it must have every
  // character in it (and the labels' Latin), not only the missing ones.
  for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,:%()-')
    all.add(ch.codePointAt(0)!);
  const candidates = fontFiles(dirs);
  for (const file of candidates) {
    const f = fontkitFont(file);
    if (f && [...all].every((cp) => f.hasGlyphForCodePoint(cp))) return file;
  }
  const chars = [...missing.keys()]
    .slice(0, 10)
    .map((cp) => String.fromCodePoint(cp));
  const [firstCp, firstField] = [...missing.entries()][0];
  const where = dirs.length ? dirs.join(', ') : '<data>/fonts/';
  throw new AgentToolError(
    'VALIDATION_ERROR',
    `${firstField}: the document has characters the bundled font (Noto Sans) cannot show: ${chars.join(
      ' '
    )}. Add ${suggestFont(firstCp)} to ${where}${
      candidates.length
        ? ` (the fonts there, ${candidates
            .map((c) => path.basename(c))
            .join(', ')}, lack some of them)`
        : ''
    } and print again; a PDF is never made with blank boxes.`,
    {
      field: firstField,
      issues: [{ field: firstField, message: 'characters without a font' }],
      printCode: 'FONT_MISSING',
      characters: chars,
      suggestedFont: suggestFont(firstCp),
      fontDir: where,
    }
  );
}

/* ------------------------------------------------------------------ */
/* Layout                                                              */
/* ------------------------------------------------------------------ */

const A4: [number, number] = [595.28, 841.89];
const MARGIN = 42;
const GREY = rgb(0.4, 0.4, 0.4);
const LINE = rgb(0.8, 0.8, 0.8);

class Layout {
  page!: PDFPage;
  y = 0;
  pages = 0;
  texts: string[] = [];
  constructor(
    private pdf: PDFDocument,
    private regular: PDFFont,
    private bold: PDFFont,
    private watermark: string | null,
    /** The glyphs of the font that draws (verifier-2 r8's backstop). */
    private coverage: FontkitFont
  ) {
    this.newPage();
  }

  /**
   * Every string is checked against the font before it is drawn: a
   * character it lacks would print as nothing, and a PDF is never handed
   * over with blank amounts or names (labels and currency included, which
   * planFonts does not see).
   */
  private assertDrawable(text: string) {
    const missing = [...text].filter(
      (ch) =>
        ch.codePointAt(0)! >= 0x20 &&
        !/\s/.test(ch) &&
        !this.coverage.hasGlyphForCodePoint(ch.codePointAt(0)!)
    );
    if (missing.length) {
      throw new AgentToolError(
        'VALIDATION_ERROR',
        `the PDF would show "${text}" with characters its font cannot draw (${[
          ...new Set(missing),
        ].join(' ')}); a PDF is never made with blank boxes`,
        {
          printCode: 'FONT_MISSING',
          characters: [...new Set(missing)],
          text,
        }
      );
    }
  }

  newPage() {
    this.page = this.pdf.addPage(A4);
    this.pages += 1;
    this.y = A4[1] - MARGIN;
    if (this.watermark) {
      const size = 96;
      const width = this.bold.widthOfTextAtSize(this.watermark, size);
      this.page.drawText(this.watermark, {
        x: A4[0] / 2 - (width * Math.SQRT1_2) / 2,
        y: A4[1] / 2 - (width * Math.SQRT1_2) / 2,
        size,
        font: this.bold,
        color: rgb(0.85, 0.85, 0.85),
        rotate: degrees(45),
      });
      this.texts.push(this.watermark);
    }
  }

  need(height: number) {
    if (this.y - height < MARGIN) this.newPage();
  }

  width(text: string, size: number, bold = false) {
    return (bold ? this.bold : this.regular).widthOfTextAtSize(nfc(text), size);
  }

  /** Split a string into lines that fit `max` points. */
  wrap(text: string, size: number, max: number, bold = false): string[] {
    const out: string[] = [];
    for (const para of nfc(text).split('\n')) {
      let line = '';
      for (const word of para.split(/(\s+)/)) {
        const next = line + word;
        if (line && this.width(next.trimEnd(), size, bold) > max) {
          out.push(line.trimEnd());
          line = word.trimStart();
        } else line = next;
      }
      out.push(line.trimEnd());
    }
    return out;
  }

  text(
    text: string,
    x: number,
    opts: {
      size?: number;
      bold?: boolean;
      color?: ReturnType<typeof rgb>;
      right?: boolean;
    } = {}
  ) {
    text = nfc(text);
    this.assertDrawable(text);
    const size = opts.size ?? 9;
    const w = opts.right ? this.width(text, size, opts.bold) : 0;
    this.page.drawText(text, {
      x: opts.right ? x - w : x,
      y: this.y,
      size,
      font: opts.bold ? this.bold : this.regular,
      color: opts.color ?? rgb(0, 0, 0),
    });
    this.texts.push(text);
  }

  rule() {
    this.page.drawLine({
      start: { x: MARGIN, y: this.y },
      end: { x: A4[0] - MARGIN, y: this.y },
      thickness: 0.5,
      color: LINE,
    });
  }
}

function partyBlock(
  l: Layout,
  heading: string,
  p: PrintParty,
  x: number,
  width: number,
  t: A4Labels
): number {
  const startY = l.y;
  l.text(heading, x, { size: 8, color: GREY });
  l.y -= 12;
  for (const name of l.wrap(p.name, 10, width, true)) {
    l.text(name, x, { size: 10, bold: true });
    l.y -= 13;
  }
  for (const line of p.address?.lines ?? []) {
    for (const part of l.wrap(line, 9, width)) {
      l.text(part, x);
      l.y -= 11;
    }
  }
  for (const [label, value] of [
    // r178: the party's label is its own country's; the company's is t's.
    [p.taxIdLabel ?? t.taxId, p.taxId],
    [t.email, p.email],
    [t.phone, p.phone],
  ] as const) {
    if (!value) continue;
    l.text(`${label}: ${value}`, x, { color: GREY });
    l.y -= 11;
  }
  const used = startY - l.y;
  l.y = startY;
  return used;
}

function draw(
  m: PrintModel,
  pdf: PDFDocument,
  regular: PDFFont,
  bold: PDFFont,
  coverage: FontkitFont
): Layout {
  const t = labelsOf(m);
  const l = new Layout(
    pdf,
    regular,
    bold,
    m.watermark ? t.watermarks[m.watermark] : null,
    coverage
  );
  // Lead tools-task r7: amounts grouped in the company's convention, at the
  // document currency's minor unit; formatting only, never rounding.
  const money = (v: string) => formatAmount(v, m.numberStyle);
  const qty = (v: number) => formatQuantity(v, m.numberStyle);
  const right = A4[0] - MARGIN;
  const half = (A4[0] - 2 * MARGIN) / 2 - 10;

  // Title and the document's own facts.
  l.text(t.titles[m.title] ?? m.title, MARGIN, { size: 18, bold: true });
  l.text(m.name, right, { size: 12, bold: true, right: true });
  l.y -= 16;
  const facts: [string, string | null][] = [
    [t.date, m.date],
    // #45: under the date, only when the invoice has one.
    [t.due, m.dueDate ?? null],
    // #47: an order's expected date, its own status (a draft says only
    // "Draft"), and why it was closed or cancelled.
    [t.expected, m.order?.expectedDate ?? null],
    [
      t.status,
      m.order ? t.orderStatuses[m.order.status] : t.statuses[m.status],
    ],
    [
      t.reason,
      m.order && (m.order.status === 'closed' || m.order.status === 'cancelled')
        ? m.order.statusReason
        : null,
    ],
    [
      t.currency,
      m.exchangeRate
        ? fillIn(t.withRate, {
            currency: m.currency,
            rate: String(m.exchangeRate),
          })
        : m.currency,
    ],
    [t.returns, m.returnAgainst],
    [t.vatSeries, m.vatInvoice?.series ?? null],
    [t.vatNumber, m.vatInvoice?.number ?? null],
    [t.vatDate, m.vatInvoice?.date ?? null],
    [
      t.paymentTerms,
      m.order?.paymentTermDays
        ? fillIn(t.days, { days: String(m.order.paymentTermDays) })
        : null,
    ],
  ];
  for (const [label, value] of facts) {
    if (!value) continue;
    l.text(`${label}: ${value}`, right, { right: true, color: GREY });
    l.y -= 11;
  }
  l.y -= 10;

  // Company and party side by side.
  const partyHeading =
    m.schemaName === 'Payment'
      ? m.payment?.paymentType === 'Pay'
        ? t.paidTo
        : t.receivedFrom
      : m.schemaName === 'PurchaseInvoice' || m.schemaName === 'PurchaseOrder'
      ? t.supplier
      : t.billTo;
  const h1 = partyBlock(l, t.from, m.company, MARGIN, half, t);
  const h2 = m.party
    ? partyBlock(l, partyHeading, m.party, MARGIN + half + 20, half, t)
    : 0;
  l.y -= Math.max(h1, h2) + 10;

  if (m.totals) {
    // Lines.
    const cols = {
      item: MARGIN,
      qty: MARGIN + 270,
      rate: MARGIN + 340,
      amount: MARGIN + 420,
      tax: MARGIN + 430,
    };
    const header = () => {
      l.need(30);
      l.rule();
      l.y -= 12;
      l.text(t.item, cols.item, { bold: true });
      l.text(t.qty, cols.qty, { bold: true, right: true });
      l.text(t.rate, cols.rate, { bold: true, right: true });
      l.text(t.amount, cols.amount, { bold: true, right: true });
      l.text(t.tax, cols.tax, { bold: true });
      l.y -= 6;
      l.rule();
      l.y -= 12;
    };
    header();
    for (const line of m.lines) {
      const item = l.wrap(
        line.description ? `${line.item}: ${line.description}` : line.item,
        9,
        cols.qty - cols.item - 50
      );
      l.need(11 * item.length + 4 + (line.entered ? 10 : 0));
      if (l.y > A4[1] - MARGIN - 1) header();
      const top = l.y;
      item.forEach((part, i) => {
        l.y = top - 11 * i;
        l.text(part, cols.item);
      });
      l.y = top;
      // A line entered in another unit prints as entered (#17/#51), its
      // stock figures (what is stored and posted) under it.
      const e = line.entered;
      l.text(
        e
          ? `${qty(e.quantity)} ${e.unit}`
          : line.unit
          ? `${qty(line.quantity)} ${line.unit}`
          : qty(line.quantity),
        cols.qty,
        { right: true }
      );
      l.text(money(e ? e.rate : line.rate), cols.rate, { right: true });
      l.text(money(line.amount), cols.amount, { right: true });
      if (line.tax) l.text(line.tax, cols.tax, { color: GREY });
      l.y = top - 11 * item.length;
      if (e) {
        l.text(
          fillIn(t.entered, {
            quantity: qty(line.quantity),
            unit: line.unit ?? '',
            rate: money(line.rate),
            entered: e.unit,
            factor: qty(e.conversionFactor),
          }).replace(/ +/g, ' '),
          cols.item,
          { color: GREY, size: 8 }
        );
        l.y -= 10;
      }
      if (line.discount) {
        l.text(
          fillIn(t.discount, { amount: money(line.discount) }),
          cols.item,
          {
            color: GREY,
            size: 8,
          }
        );
        l.y -= 10;
      }
      l.y -= 3;
    }
    l.rule();
    l.y -= 14;

    // Totals: the document's own figures.
    const rows: [string, string, boolean][] = [
      [t.netTotal, money(m.totals.netTotal), false],
    ];
    for (const t of m.taxes)
      rows.push([`${t.account} ${t.rate}%`, money(t.amount), false]);
    if (m.totals.discount)
      rows.push([
        fillIn(t.discount, { amount: '' }).trim(),
        money(m.totals.discount),
        false,
      ]);
    rows.push([
      fillIn(t.grandTotal, { currency: m.currency }),
      money(m.totals.grandTotal),
      true,
    ]);
    // The outstanding amount is in the company's currency: under a foreign
    // invoice's total it says which (task b122; the app page's words).
    if (m.totals.outstanding !== null)
      rows.push([
        m.totals.outstandingCurrency
          ? fillIn(t.outstandingIn, { currency: m.totals.outstandingCurrency })
          : t.outstanding,
        money(m.totals.outstanding),
        false,
      ]);
    for (const [label, value, strong] of rows) {
      l.need(14);
      l.text(label, cols.rate, { right: true, bold: strong });
      l.text(value, cols.amount, { right: true, bold: strong });
      l.y -= 13;
    }
  }

  if (m.payment) {
    l.need(60);
    l.rule();
    l.y -= 14;
    const rows: [string, string | null][] = [
      [t.amount, `${money(m.payment.amount)} ${m.currency}`],
      [t.method, m.payment.paymentMethod],
      [t.reference, m.payment.referenceId],
      [t.cleared, m.payment.clearanceDate],
    ];
    for (const [label, value] of rows) {
      if (!value) continue;
      l.text(label, MARGIN, { color: GREY });
      l.text(value, MARGIN + 90, { bold: label === t.amount });
      l.y -= 13;
    }
    if (m.payment.for.length) {
      l.y -= 4;
      l.text(t.settles, MARGIN, { color: GREY });
      l.y -= 13;
      for (const f of m.payment.for) {
        l.need(13);
        l.text(f.referenceName, MARGIN + 90);
        l.text(money(f.amount), MARGIN + 300, { right: true });
        l.y -= 13;
      }
    }
  }

  if (m.terms) {
    l.y -= 10;
    l.need(24);
    l.text(t.terms, MARGIN, { color: GREY });
    l.y -= 12;
    for (const part of l.wrap(m.terms, 8, A4[0] - 2 * MARGIN)) {
      l.need(11);
      l.text(part, MARGIN, { size: 8 });
      l.y -= 10;
    }
  }
  return l;
}

export const pdfLibEngine: PdfEngine = {
  id: 'pdf-lib',
  async render(model, options = {}) {
    const fallback = planFonts(model, options.fontDirs ?? []);
    const pdf = await PDFDocument.create();
    pdf.registerFontkit(fontkit);
    pdf.setTitle(`${model.title} ${model.name}`);
    pdf.setProducer('Pacioli');
    pdf.setCreator('Pacioli');
    const embed = (file: string) => embedPdfFont(pdf, file);
    const regularFile = fallback ?? path.join(BUNDLED_FONT_DIR, REGULAR);
    const boldFile = fallback ?? path.join(BUNDLED_FONT_DIR, BOLD);
    const regular = await embed(regularFile);
    const bold = boldFile === regularFile ? regular : await embed(boldFile);
    const layout = draw(
      model,
      pdf,
      regular,
      bold,
      fontkitFont(regularFile) ??
        fontkitFont(path.join(BUNDLED_FONT_DIR, REGULAR))!
    );
    const bytes = await savePdf(pdf);
    return {
      bytes,
      pages: layout.pages,
      texts: layout.texts,
      fonts: [...new Set([regularFile, boldFile])].map((f) => path.basename(f)),
    };
  },
};

let engine: PdfEngine = pdfLibEngine;
export const getPdfEngine = () => engine;
/** For another engine (a browser, later); tests restore the default. */
export function setPdfEngine(e: PdfEngine) {
  engine = e;
}
