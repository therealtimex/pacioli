/**
 * #108 (lead core2-task r120): a statutory form (get_statutory_form) as a
 * PDF, in the form's own columns and language: B01a-DNN, B02-DNN, B03-DNN
 * and the others (label, code, note, one column per form column), and the
 * account tables such as F01-DNN (account number, name, the six amounts).
 * A4 landscape when the form has more than three amount columns.
 *
 * The page: the company, the form's name, "BẢN XEM TRƯỚC …" while it is a
 * preview, the period or date and the currency, the table (its header again
 * on every page; totals in bold; lines read only by a check are left out,
 * as in the CSV), then the form's checks, each with "tied" or the
 * difference. The model holds the strings; the renderer computes nothing.
 * Fonts as for every print (Noto Sans, a fallback from `<data>/fonts`, else
 * FONT_MISSING: never blank boxes).
 */
import fontkit from '@pdf-lib/fontkit';
import { Fyo } from 'fyo';
import path from 'path';
import { PDFDocument, PDFFont, PDFPage, rgb } from 'pdf-lib';
import type {
  AccountTableDefinition,
  FormDefinition,
} from 'regional/forms/types';
import { getCountryInfo } from 'utils/misc';
import { oldWriteOffFormWords } from '../books/oldWriteOffs';
import { AgentToolError } from '../errors';
import type { EvaluatedAccountTable } from '../forms/accountTable';
import { TOTAL_CODE } from '../forms/accountTable';
import { translationLines } from '../forms/translate';
import type { TranslationWords } from '../forms/translate';
import {
  formWhen,
  cashNoticeWords,
  interestWords,
  loansMadeWords,
  missingFromNote,
  printedCell,
} from '../forms/cells';
import type { EvaluatedForm } from '../forms/engine';
import { AmountStyle, amountStyle, formatAmount } from './numberFormat';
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

export const FORM_PREVIEW_BANNER =
  'BẢN XEM TRƯỚC, CẦN KẾ TOÁN RÀ SOÁT / PREVIEW, NEEDS LOCAL REVIEW';

export interface FormPrintModel {
  companyName: string;
  title: string;
  /** The preview banner, or null once reviewed. */
  banner: string | null;
  /** The period or date and the currency, as one line. */
  when: string;
  /** tools r150: lines under it (a book's days, and why some are left out). */
  notes?: string[];
  landscape: boolean;
  /** Header cells; `amount` columns are right-aligned. */
  columns: { text: string; amount: boolean; weight: number }[];
  rows: {
    cells: string[];
    bold: boolean;
    indent: number;
    /**
     * core2 r136b: this cell holds words, not an amount (a line Pacioli
     * leaves to the accountant): drawn left-aligned and wrapped across it
     * and every column after it.
     */
    span?: number;
  }[];
  checks: string[];
  pageLabel: string;
}

const PREVIEW_WORDS = {
  checks: 'Kiểm tra / Checks',
  tied: 'khớp / ties',
  off: 'lệch / differs by',
  untied: 'không khớp / does not tie',
  missing: 'Chưa có trong bảng này / Not in this table',
  page: 'Trang / Page',
  unit: 'Đơn vị tính / Currency',
};

/** The print model of an evaluated form (either kind). */
export async function formPrintModel(
  fyo: Fyo,
  read:
    | { def: FormDefinition; out: EvaluatedForm; table?: undefined }
    | { def: AccountTableDefinition; out: EvaluatedAccountTable; table: true }
): Promise<FormPrintModel> {
  const country = (await fyo.getValue('AccountingSettings', 'country')) as
    | string
    | undefined;
  const locale = (country && getCountryInfo()[country]?.locale) || 'en-US';
  const companyName =
    ((await fyo.getValue('AccountingSettings', 'companyName')) as string) || '';
  const style: AmountStyle = amountStyle(locale, read.out.currency);
  const amount = (v: string | undefined) =>
    v === undefined ? '' : formatAmount(v, style);
  const range = (c: {
    date?: string;
    fromDate?: string;
    toDate?: string;
  }): string =>
    c.date ? String(c.date) : `${String(c.fromDate)} – ${String(c.toDate)}`;
  const banner = read.def.status === 'preview' ? FORM_PREVIEW_BANNER : null;
  const checks = read.out.checks.map((c) => {
    const words = c.ties
      ? PREVIEW_WORDS.tied
      : Number(c.difference) === 0
      ? PREVIEW_WORDS.untied
      : `${PREVIEW_WORDS.off} ${amount(c.difference)}`;
    return `${c.label.local}: ${words}`;
  });
  // Task vn10 (#108): a note names what it misses, before its checks: some
  // of them can tie without it.
  if (!read.table)
    checks.unshift(
      ...missingFromNote(read.def, read.out).map(
        ({ label, balances }) =>
          `${PREVIEW_WORDS.missing}: ${label}, ${read.out.columns
            .filter((c) => balances[c.key])
            .map((c) => `${c.label.local} ${amount(balances[c.key])}`)
            .join('; ')}`
      ),
      ...loansMadeWords(read.out),
      ...cashNoticeWords(read.out, amount),
      ...interestWords(read.out)
    );

  if (read.table) {
    const { def, out } = read;
    const amountCols = def.columns;
    return {
      companyName,
      title: def.name.local,
      banner,
      when: `${range(out.columns[0])}; ${PREVIEW_WORDS.unit}: ${out.currency}`,
      landscape: true,
      columns: [
        { text: def.csvHeaders.code, amount: false, weight: 1.1 },
        { text: def.csvHeaders.name, amount: false, weight: 3.2 },
        ...amountCols.map((c) => ({
          text: def.columnLabels[c].local,
          amount: true,
          weight: 1.6,
        })),
      ],
      rows: out.lines.map((l) => {
        const total = l.code === TOTAL_CODE;
        return {
          cells: [
            total ? '' : l.code,
            l.label.local,
            ...amountCols.map((c) => amount(l.amounts[c])),
          ],
          bold: total || l.level <= 1,
          indent: total ? 0 : Math.max(0, l.level - 1),
        };
      }),
      checks: [
        ...(out.oldWriteOffs ?? []).map((o) => {
          const w = oldWriteOffFormWords(o.account, amount(o.amount));
          return `${w.local} / ${w.en}`;
        }),
        ...checks,
      ],
      pageLabel: PREVIEW_WORDS.page,
    };
  }

  const { def, out } = read;
  const when = `${formWhen(out)}; ${PREVIEW_WORDS.unit}: ${out.currency}`;
  const printed = out.lines.filter((l) => !l.checkOnly);
  const first = out.columns[0]?.key;
  const cell = (l: typeof printed[number], column: string) => {
    const v = printedCell(l, column, column === first);
    // core2 r127: the fill words pass formatAmount unchanged (not a number).
    return v === '' ? '' : amount(v);
  };
  if (def.layout === 'transposed') {
    // #108: B09-DNN's equity table: the lines across, the columns down.
    return {
      companyName,
      title: def.name.local,
      banner,
      when,
      landscape: printed.length > 3,
      columns: [
        { text: def.csvHeaders.label, amount: false, weight: 3 },
        ...printed.map((l) => ({
          text: `${l.label.local} (${l.code})`,
          amount: true,
          weight: 1.8,
        })),
      ],
      rows: out.columns.map((c) => ({
        cells: [c.label?.local ?? c.key, ...printed.map((l) => cell(l, c.key))],
        bold: c.key === 'periodClosing' || c.key === 'periodOpening',
        indent: 0,
      })),
      checks,
      pageLabel: PREVIEW_WORDS.page,
    };
  }
  // core2 r136b (Product/UX r136 S2): a form with no figures (B09a-DN,
  // the notes' outlines) prints its words in one wide column, left-aligned
  // and wrapped, with no empty period columns.
  if (printed.every((l) => l.source.kind === 'none')) {
    return {
      companyName,
      title: def.name.local,
      banner,
      when,
      landscape: false,
      columns: [
        { text: def.csvHeaders.label, amount: false, weight: 4 },
        { text: def.csvHeaders.code, amount: false, weight: 0.8 },
        { text: def.csvHeaders.note, amount: false, weight: 4 },
      ],
      rows: printed.map((l) => ({
        cells: [
          l.label.local,
          l.code,
          [l.note, l.fill?.local].filter(Boolean).join(' '),
        ],
        bold: l.level === 0,
        indent: Math.max(0, l.level - 1),
      })),
      checks,
      pageLabel: PREVIEW_WORDS.page,
    };
  }
  // core2 r177 (#111 P1): a form in VND from other books says so.
  const t = translationLines(
    (out as { translation?: TranslationWords }).translation
  );
  // v121 (#121): why a column's figures print as a dash.
  const unknown = (out.interim?.indeterminate ?? []).map(
    (u) => `— ${u.words.local}`
  );
  return {
    companyName,
    title: def.name.local,
    banner,
    when,
    ...(t.length || unknown.length ? { notes: [...t, ...unknown] } : {}),
    landscape: out.columns.length > 3,
    columns: [
      { text: def.csvHeaders.label, amount: false, weight: 5 },
      { text: def.csvHeaders.code, amount: false, weight: 0.8 },
      { text: def.csvHeaders.note, amount: false, weight: 1 },
      ...out.columns.map((c) => ({
        text: c.label?.local ?? c.key,
        amount: true,
        weight: 1.8,
      })),
    ],
    rows: printed.map((l) => ({
      cells: [
        l.label.local,
        l.code,
        l.note ?? '',
        ...out.columns.map((c) => cell(l, c.key)),
      ],
      bold: l.level === 0,
      indent: Math.max(0, l.level - 1),
      // core2 r136b: a line's fill words span the amount columns.
      ...(l.source.kind === 'none' && l.fill && out.columns.length
        ? { span: 3 }
        : {}),
    })),
    checks,
    pageLabel: PREVIEW_WORDS.page,
  };
}

const MARGIN = 36;
const SIZE = 8;
const LINE = 11;

class FormLayout {
  page!: PDFPage;
  y = 0;
  pages = 0;
  texts: string[] = [];
  runs: NonNullable<RenderedPdf['runs']> = [];
  private xs: number[] = [];
  private widths: number[] = [];

  constructor(
    private pdf: PDFDocument,
    private regular: PDFFont,
    private bold: PDFFont,
    private coverage: FontkitFont,
    private m: FormPrintModel
  ) {
    const [w] = this.size;
    const usable = w - 2 * MARGIN;
    const total = m.columns.reduce((a, c) => a + c.weight, 0);
    let x = MARGIN;
    for (const c of m.columns) {
      const cw = (usable * c.weight) / total;
      this.xs.push(x);
      this.widths.push(cw);
      x += cw;
    }
  }

  get size(): [number, number] {
    return this.m.landscape ? [841.89, 595.28] : [595.28, 841.89];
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
        `the form would show "${text}" with characters its font cannot draw (${[
          ...new Set(missing),
        ].join(' ')}); a PDF is never made with blank boxes`,
        { printCode: 'FONT_MISSING', characters: [...new Set(missing)], text }
      );
  }

  width(text: string, size: number, bold = false) {
    return (bold ? this.bold : this.regular).widthOfTextAtSize(nfc(text), size);
  }

  wrap(text: string, size: number, max: number, bold = false): string[] {
    text = nfc(text);
    const out: string[] = [];
    let line = '';
    const fits = (t: string) => this.width(t, size, bold) <= max;
    for (const word of text.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (fits(next)) {
        line = next;
        continue;
      }
      if (line) out.push(line);
      let rest = word;
      while (!fits(rest)) {
        let cut = rest.length - 1;
        while (cut > 1 && !fits(rest.slice(0, cut))) cut--;
        out.push(rest.slice(0, cut));
        rest = rest.slice(cut);
      }
      line = rest;
    }
    if (line) out.push(line);
    return out.length ? out : [''];
  }

  draw(
    text: string,
    x: number,
    y: number,
    size: number,
    opts: { bold?: boolean; color?: [number, number, number] } = {}
  ) {
    if (!text) return;
    text = nfc(text);
    this.check(text);
    this.texts.push(text);
    this.runs.push({
      text,
      page: this.pages,
      x,
      y,
      width: this.width(text, size, opts.bold),
    });
    this.page.drawText(text, {
      x,
      y,
      size,
      font: opts.bold ? this.bold : this.regular,
      color: opts.color ? rgb(...opts.color) : rgb(0, 0, 0),
    });
  }

  newPage() {
    this.page = this.pdf.addPage(this.size);
    this.pages++;
    this.y = this.size[1] - MARGIN;
    this.draw(
      `${this.m.pageLabel} ${this.pages}`,
      this.size[0] - MARGIN - 60,
      MARGIN / 2,
      7
    );
  }

  ensure(height: number, header = true) {
    if (this.y - height >= MARGIN) return;
    this.newPage();
    if (header) this.header();
  }

  /** The table's header row (on every page). */
  header() {
    const cells = this.m.columns.map((c, i) =>
      this.wrap(c.text, SIZE, this.widths[i] - 4, true)
    );
    const rows = Math.max(...cells.map((c) => c.length));
    const h = rows * LINE + 4;
    this.page.drawRectangle({
      x: MARGIN,
      y: this.y - h,
      width: this.size[0] - 2 * MARGIN,
      height: h,
      color: rgb(0.93, 0.93, 0.93),
    });
    cells.forEach((lines, i) =>
      lines.forEach((t, k) =>
        this.draw(t, this.xs[i] + 2, this.y - LINE * (k + 1), SIZE, {
          bold: true,
        })
      )
    );
    this.y -= h + 2;
  }

  row(r: FormPrintModel['rows'][number]) {
    const spanned = (i: number) => r.span !== undefined && i >= r.span;
    const spanWidth =
      r.span === undefined
        ? 0
        : this.widths.slice(r.span).reduce((a, w) => a + w, 0);
    const cells = r.cells.map((text, i) => {
      if (spanned(i))
        return i === r.span ? this.wrap(text, SIZE, spanWidth - 4, r.bold) : [];
      return this.m.columns[i].amount
        ? [text]
        : this.wrap(
            text,
            SIZE,
            this.widths[i] - 4 - this.indentOf(r, i),
            r.bold
          );
    });
    const rows = Math.max(...cells.map((c) => c.length));
    this.ensure(rows * LINE + 2);
    cells.forEach((lines, i) =>
      lines.forEach((t, k) => {
        const y = this.y - LINE * (k + 1);
        if (this.m.columns[i].amount && !spanned(i)) {
          const w = this.width(t, SIZE, r.bold);
          this.draw(t, this.xs[i] + this.widths[i] - 2 - w, y, SIZE, {
            bold: r.bold,
          });
        } else {
          this.draw(t, this.xs[i] + 2 + this.indentOf(r, i), y, SIZE, {
            bold: r.bold,
          });
        }
      })
    );
    this.y -= rows * LINE + 2;
    this.page.drawLine({
      start: { x: MARGIN, y: this.y + 1 },
      end: { x: this.size[0] - MARGIN, y: this.y + 1 },
      thickness: 0.3,
      color: rgb(0.8, 0.8, 0.8),
    });
  }

  /** The label column (the first text column that is not a code) indents. */
  private indentOf(r: FormPrintModel['rows'][number], i: number) {
    const labelColumn = this.m.columns[0].weight >= 3 ? 0 : 1;
    return i === labelColumn ? r.indent * 8 : 0;
  }
}

function formTexts(m: FormPrintModel) {
  return [
    { text: m.companyName, field: 'companyName' },
    { text: m.title, field: 'title' },
    { text: m.banner ?? '', field: 'banner' },
    { text: m.when, field: 'when' },
    ...(m.notes ?? []).map((text, i) => ({ text, field: `notes[${i}]` })),
    ...m.columns.map((c, i) => ({ text: c.text, field: `columns[${i}]` })),
    ...m.rows.flatMap((r, i) =>
      r.cells.map((text, k) => ({ text, field: `rows[${i}][${k}]` }))
    ),
    ...m.checks.map((text, i) => ({ text, field: `checks[${i}]` })),
    { text: m.pageLabel, field: 'pageLabel' },
    ...Object.values(PREVIEW_WORDS).map((text) => ({ text, field: 'labels' })),
  ].filter((x) => x.text);
}

/**
 * tools r144 (the bookkeeper's v0.4.8 check): one file name for a form's or
 * a book's PDF and its CSV, the page's rule (ui/src/lib/statements.ts
 * `csvFileName`): the id and its dates joined by "_", each part kept to
 * letters, digits, ".", "_" and "-". "VN-F01-DNN_2026-01-01_2026-12-31.pdf".
 */
export function exportFileName(
  id: string,
  dates: (string | null | undefined)[],
  ext: 'pdf' | 'csv'
): string {
  const parts = [id, ...dates.filter(Boolean)].map((p) =>
    String(p)
      .replace(/[^A-Za-z0-9._-]+/g, '-')
      .replace(/-{2,}/g, '-')
      .replace(/^-|-$/g, '')
  );
  return `${parts.join('_')}.${ext}`;
}

export async function renderForm(
  m: FormPrintModel,
  options: RenderOptions = {}
): Promise<RenderedPdf> {
  const fallback = planFontsFor(formTexts(m), options.fontDirs ?? []);
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(`${m.title} ${m.when}`);
  pdf.setProducer('Pacioli');
  pdf.setCreator('Pacioli');
  const embed = (file: string) => embedPdfFont(pdf, file);
  const regularFile = fallback ?? path.join(BUNDLED_FONT_DIR, REGULAR);
  const boldFile = fallback ?? path.join(BUNDLED_FONT_DIR, BOLD);
  const regular = await embed(regularFile);
  const bold = boldFile === regularFile ? regular : await embed(boldFile);
  const l = new FormLayout(
    pdf,
    regular,
    bold,
    fontkitFont(regularFile) ??
      fontkitFont(path.join(BUNDLED_FONT_DIR, REGULAR))!,
    m
  );
  const [pageWidth] = l.size;
  const textWidth = pageWidth - 2 * MARGIN;
  l.newPage();
  for (const t of l.wrap(m.companyName, 10, textWidth, true)) {
    l.draw(t, MARGIN, l.y - 10, 10, { bold: true });
    l.y -= 13;
  }
  l.y -= 4;
  for (const t of l.wrap(m.title, 13, textWidth, true)) {
    l.draw(t, MARGIN, l.y - 13, 13, { bold: true });
    l.y -= 16;
  }
  if (m.banner) {
    l.draw(m.banner, MARGIN, l.y - 10, 9, {
      bold: true,
      color: [0.75, 0.1, 0.1],
    });
    l.y -= 14;
  }
  for (const t of l.wrap(m.when, 9, textWidth)) {
    l.draw(t, MARGIN, l.y - 9, 9);
    l.y -= 12;
  }
  for (const n of m.notes ?? [])
    for (const t of l.wrap(n, 9, textWidth)) {
      l.draw(t, MARGIN, l.y - 9, 9);
      l.y -= 12;
    }
  l.y -= 6;
  l.header();
  for (const r of m.rows) l.row(r);
  if (m.checks.length) {
    l.y -= 8;
    l.ensure(LINE * 2, false);
    l.draw(PREVIEW_WORDS.checks, MARGIN, l.y - LINE, 9, { bold: true });
    l.y -= LINE + 3;
    for (const c of m.checks) {
      for (const t of l.wrap(c, SIZE, textWidth)) {
        l.ensure(LINE, false);
        l.draw(t, MARGIN, l.y - LINE, SIZE);
        l.y -= LINE;
      }
    }
  }
  const bytes = await savePdf(pdf, options.copy);
  return {
    bytes,
    pages: l.pages,
    texts: l.texts,
    runs: l.runs,
    fonts: [...new Set([regularFile, boldFile])].map((f) => path.basename(f)),
  };
}
