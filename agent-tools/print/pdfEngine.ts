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
import { PDFDocument, PDFFont, PDFPage, degrees, rgb } from 'pdf-lib';
import { AgentToolError } from '../errors';
import { formatAmount, formatQuantity } from './numberFormat';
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
  width: number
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
    ['Tax ID', p.taxId],
    ['Email', p.email],
    ['Phone', p.phone],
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
  const l = new Layout(pdf, regular, bold, m.watermark, coverage);
  // Lead tools-task r7: amounts grouped in the company's convention, at the
  // document currency's minor unit; formatting only, never rounding.
  const money = (v: string) => formatAmount(v, m.numberStyle);
  const qty = (v: number) => formatQuantity(v, m.numberStyle);
  const right = A4[0] - MARGIN;
  const half = (A4[0] - 2 * MARGIN) / 2 - 10;

  // Title and the document's own facts.
  l.text(m.title, MARGIN, { size: 18, bold: true });
  l.text(m.name, right, { size: 12, bold: true, right: true });
  l.y -= 16;
  const facts: [string, string | null][] = [
    ['Date', m.date],
    // #45: under the date, only when the invoice has one.
    ['Due', m.dueDate ?? null],
    [
      'Status',
      m.status === 'submitted'
        ? 'Posted'
        : m.status === 'draft'
        ? 'Draft'
        : 'Cancelled',
    ],
    [
      'Currency',
      m.exchangeRate ? `${m.currency} (rate ${m.exchangeRate})` : m.currency,
    ],
    ['Returns', m.returnAgainst],
    ['VAT invoice series', m.vatInvoice?.series ?? null],
    ['VAT invoice number', m.vatInvoice?.number ?? null],
    ['VAT invoice date', m.vatInvoice?.date ?? null],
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
        ? 'Paid to'
        : 'Received from'
      : m.schemaName === 'PurchaseInvoice'
      ? 'Supplier'
      : 'Bill to';
  const h1 = partyBlock(l, 'From', m.company, MARGIN, half);
  const h2 = m.party
    ? partyBlock(l, partyHeading, m.party, MARGIN + half + 20, half)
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
      l.text('Item', cols.item, { bold: true });
      l.text('Qty', cols.qty, { bold: true, right: true });
      l.text('Rate', cols.rate, { bold: true, right: true });
      l.text('Amount', cols.amount, { bold: true, right: true });
      l.text('Tax', cols.tax, { bold: true });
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
          `= ${qty(line.quantity)} ${line.unit ?? ''} at ${money(
            line.rate
          )} (1 ${e.unit} = ${qty(e.conversionFactor)} ${
            line.unit ?? ''
          })`.replace(/ +/g, ' '),
          cols.item,
          { color: GREY, size: 8 }
        );
        l.y -= 10;
      }
      if (line.discount) {
        l.text(`Discount ${money(line.discount)}`, cols.item, {
          color: GREY,
          size: 8,
        });
        l.y -= 10;
      }
      l.y -= 3;
    }
    l.rule();
    l.y -= 14;

    // Totals: the document's own figures.
    const rows: [string, string, boolean][] = [
      ['Net total', money(m.totals.netTotal), false],
    ];
    for (const t of m.taxes)
      rows.push([`${t.account} ${t.rate}%`, money(t.amount), false]);
    if (m.totals.discount)
      rows.push(['Discount', money(m.totals.discount), false]);
    rows.push([
      `Grand total (${m.currency})`,
      money(m.totals.grandTotal),
      true,
    ]);
    if (m.totals.outstanding !== null)
      rows.push(['Outstanding', money(m.totals.outstanding), false]);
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
      ['Amount', `${money(m.payment.amount)} ${m.currency}`],
      ['Method', m.payment.paymentMethod],
      ['Reference', m.payment.referenceId],
      ['Cleared', m.payment.clearanceDate],
    ];
    for (const [label, value] of rows) {
      if (!value) continue;
      l.text(label, MARGIN, { color: GREY });
      l.text(value, MARGIN + 90, { bold: label === 'Amount' });
      l.y -= 13;
    }
    if (m.payment.for.length) {
      l.y -= 4;
      l.text('Settles', MARGIN, { color: GREY });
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
    l.text('Terms', MARGIN, { color: GREY });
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
    const embed = (file: string) =>
      pdf.embedFont(fs.readFileSync(file), { subset: true });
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
    const bytes = await pdf.save({ useObjectStreams: false });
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
