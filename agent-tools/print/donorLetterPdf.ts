/**
 * Pacioli (#91, preview): a donor acknowledgment letter as a PDF (IRS
 * Publication 1771). US Letter (lead Q3), en only (decision 7: the legal
 * text is US English).
 *
 * The organisation's name, address and EIN come from the company's details;
 * the donor's name and address from the party. Each contribution of the
 * year with its date, amount received, the value of goods or services in
 * return and the deductible part; then either "No goods or services were
 * provided in exchange for this contribution" or, per quid pro quo
 * contribution, the disclosure with the good-faith estimate and the
 * deductible part. Every page says "Preview: review with a US tax
 * preparer" until one has reviewed the wording.
 *
 * The model holds every string; the renderer computes nothing. Fonts as for
 * every print (Noto Sans, a fallback from `<data>/fonts`, else
 * FONT_MISSING: never blank boxes).
 */
import fontkit from '@pdf-lib/fontkit';
import fs from 'fs';
import path from 'path';
import { PDFDocument, PDFFont, PDFPage, rgb } from 'pdf-lib';
import { AgentToolError } from '../errors';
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
} from './pdfEngine';

export const DONOR_LETTER_LANGUAGES = ['en'] as const;
export const PREVIEW_BANNER = 'Preview: review with a US tax preparer';

export interface DonorLetterRow {
  date: string;
  document: string;
  received: string;
  value: string;
  deductible: string;
  /** What was given in return, when anything was. */
  description: string | null;
}

export interface DonorLetterModel {
  status: 'preview';
  banner: string;
  language: 'en';
  paper: 'Letter';
  organization: { name: string; address: string[]; ein: string | null };
  donor: { name: string; address: string[] };
  /** The letter's date, as printed. */
  date: string;
  /** 91b: the same date as YYYY-MM-DD, for the PDF's fixed dates. */
  isoDate?: string;
  year: number;
  currency: string;
  subject: string;
  intro: string;
  columns: {
    date: string;
    document: string;
    received: string;
    value: string;
    deductible: string;
  };
  rows: DonorLetterRow[];
  totals: {
    label: string;
    received: string;
    value: string;
    deductible: string;
  };
  /** The "no goods or services" statement and the disclosures, in order. */
  statements: string[];
  closing: string[];
  pageLabel: string;
}

export interface LetterContribution {
  date: string;
  document: string;
  received: string;
  value: string;
  deductible: string;
  description: string | null;
  quidProQuo: boolean;
}

const fill = (template: string, values: Record<string, string>) =>
  template.replace(/\{(\w+)\}/g, (_, k: string) => values[k] ?? '');

export const LETTER_WORDS = {
  subject: 'Re: Your contributions in {year}',
  intro:
    'Thank you for your support of {org}. This letter acknowledges the cash contributions we received from you in {year}, listed below. Amounts are in {currency}.',
  /** 91b (Product/UX S4 4): amounts already carry the dollar sign. */
  introDollars:
    'Thank you for your support of {org}. This letter acknowledges the cash contributions we received from you in {year}, listed below.',
  columns: {
    date: 'Date',
    document: 'Reference',
    received: 'Amount received',
    value: 'Goods or services',
    deductible: 'Deductible',
  },
  total: 'Total',
  noGoodsOne:
    'No goods or services were provided in exchange for this contribution.',
  noGoodsAll:
    'No goods or services were provided in exchange for these contributions.',
  noGoodsSome:
    'No goods or services were provided in exchange for your contribution of {amount} on {date}.',
  disclosure:
    'Disclosure for your contribution of {amount} on {date}: in exchange for your contribution, you received {description}, with a good-faith estimated value of {value}. The amount of your contribution that is deductible for federal income tax purposes is limited to the excess of the money you contributed over the value of the goods or services we provided: {deductible}.',
  goodsOrServices: 'goods or services',
  keep: 'Please keep this letter for your tax records.',
  ein: 'EIN: {ein}',
  page: 'Page {n}',
};

/** The model, from the contributions as they are printed (amounts formatted). */
export function donorLetterModel(input: {
  organization: { name: string; address: string[]; ein: string | null };
  donor: { name: string; address: string[] };
  date: string;
  isoDate?: string;
  year: number;
  currency: string;
  /** The amounts carry the currency's sign ($): no "Amounts are in". */
  currencyShown?: boolean;
  contributions: LetterContribution[];
  totals: { received: string; value: string; deductible: string };
}): DonorLetterModel {
  const w = LETTER_WORDS;
  const cs = input.contributions;
  const plain = cs.filter((c) => !c.quidProQuo);
  const statements: string[] = [];
  if (plain.length && plain.length === cs.length) {
    statements.push(cs.length === 1 ? w.noGoodsOne : w.noGoodsAll);
  } else {
    for (const c of plain)
      statements.push(
        fill(w.noGoodsSome, { amount: c.received, date: c.date })
      );
  }
  for (const c of cs.filter((x) => x.quidProQuo)) {
    statements.push(
      fill(w.disclosure, {
        amount: c.received,
        date: c.date,
        description: c.description || w.goodsOrServices,
        value: c.value,
        deductible: c.deductible,
      })
    );
  }
  return {
    status: 'preview',
    banner: PREVIEW_BANNER,
    language: 'en',
    paper: 'Letter',
    organization: input.organization,
    donor: input.donor,
    date: input.date,
    ...(input.isoDate ? { isoDate: input.isoDate } : {}),
    year: input.year,
    currency: input.currency,
    subject: fill(w.subject, { year: String(input.year) }),
    intro: fill(input.currencyShown ? w.introDollars : w.intro, {
      org: input.organization.name,
      year: String(input.year),
      currency: input.currency,
    }),
    columns: { ...w.columns },
    rows: cs.map((c) => ({
      date: c.date,
      document: c.document,
      received: c.received,
      value: c.value,
      deductible: c.deductible,
      description: c.description,
    })),
    totals: { label: w.total, ...input.totals },
    statements,
    closing: [w.keep, input.organization.name],
    pageLabel: w.page,
  };
}

const LETTER: [number, number] = [612, 792];
const MARGIN = 54;
const GREY = rgb(0.4, 0.4, 0.4);
const LINE = rgb(0.8, 0.8, 0.8);
const BANNER = rgb(0.75, 0.2, 0.1);
const COL = {
  date: MARGIN,
  document: 130,
  received: 380,
  value: 470,
  deductible: 558,
};

class LetterLayout {
  page!: PDFPage;
  y = 0;
  pages = 0;
  texts: string[] = [];
  constructor(
    private pdf: PDFDocument,
    private regular: PDFFont,
    private bold: PDFFont,
    private coverage: FontkitFont,
    private m: DonorLetterModel
  ) {}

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
        `the letter would show "${text}" with characters its font cannot draw (${[
          ...new Set(missing),
        ].join(' ')}); a PDF is never made with blank boxes`,
        { printCode: 'FONT_MISSING', characters: [...new Set(missing)], text }
      );
  }

  width(text: string, size: number, bold = false) {
    return (bold ? this.bold : this.regular).widthOfTextAtSize(nfc(text), size);
  }

  wrap(text: string, size: number, max: number, bold = false): string[] {
    const out: string[] = [];
    let line = '';
    const fits = (t: string) => this.width(t, size, bold) <= max;
    for (const word of nfc(text).split(/\s+/).filter(Boolean)) {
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
    return out;
  }

  text(
    text: string,
    x: number,
    o: {
      size?: number;
      bold?: boolean;
      right?: boolean;
      grey?: boolean;
      color?: ReturnType<typeof rgb>;
    } = {}
  ) {
    if (!text) return;
    text = nfc(text);
    this.check(text);
    const size = o.size ?? 10;
    const w = o.right ? this.width(text, size, o.bold) : 0;
    this.page.drawText(text, {
      x: x - w,
      y: this.y,
      size,
      font: o.bold ? this.bold : this.regular,
      color: o.color ?? (o.grey ? GREY : rgb(0, 0, 0)),
    });
    this.texts.push(text);
  }

  /** A wrapped paragraph from the left margin, `max` wide. */
  paragraph(
    text: string,
    o: { size?: number; bold?: boolean; grey?: boolean; x?: number } = {}
  ) {
    const size = o.size ?? 10;
    const x = o.x ?? MARGIN;
    for (const line of this.wrap(text, size, LETTER[0] - MARGIN - x, o.bold)) {
      this.need(size + 4);
      this.text(line, x, { size, bold: o.bold, grey: o.grey });
      this.y -= size + 4;
    }
  }

  rule() {
    this.page.drawLine({
      start: { x: MARGIN, y: this.y },
      end: { x: LETTER[0] - MARGIN, y: this.y },
      thickness: 0.5,
      color: LINE,
    });
  }

  newPage() {
    this.page = this.pdf.addPage(LETTER);
    this.pages += 1;
    // The preview banner on every page, and the page number.
    this.y = LETTER[1] - 30;
    this.text(
      this.m.banner,
      LETTER[0] / 2 + this.width(this.m.banner, 10, true) / 2,
      {
        size: 10,
        bold: true,
        right: true,
        color: BANNER,
      }
    );
    this.y = 28;
    this.text(
      fill(this.m.pageLabel, { n: String(this.pages) }),
      LETTER[0] - MARGIN,
      {
        size: 8,
        right: true,
        grey: true,
      }
    );
    this.y = LETTER[1] - MARGIN - 16;
  }

  need(height: number) {
    if (this.y - height < MARGIN) this.newPage();
  }
}

function lay(m: DonorLetterModel, l: LetterLayout) {
  l.newPage();
  // The organisation.
  l.text(m.organization.name, MARGIN, { size: 14, bold: true });
  l.y -= 16;
  for (const a of m.organization.address) {
    l.text(a, MARGIN, { size: 9, grey: true });
    l.y -= 12;
  }
  if (m.organization.ein) {
    l.text(fill(LETTER_WORDS.ein, { ein: m.organization.ein }), MARGIN, {
      size: 9,
      grey: true,
    });
    l.y -= 12;
  }
  l.y -= 14;
  l.text(m.date, MARGIN);
  l.y -= 24;
  // The donor.
  l.text(m.donor.name, MARGIN, { bold: true });
  l.y -= 13;
  for (const a of m.donor.address) {
    l.text(a, MARGIN);
    l.y -= 13;
  }
  l.y -= 14;
  l.text(m.subject, MARGIN, { bold: true });
  l.y -= 20;
  l.paragraph(m.intro);
  l.y -= 8;

  // The table.
  const head = () => {
    l.text(m.columns.date, COL.date, { size: 9, bold: true });
    l.text(m.columns.document, COL.document, { size: 9, bold: true });
    l.text(m.columns.received, COL.received, {
      size: 9,
      bold: true,
      right: true,
    });
    l.text(m.columns.value, COL.value, { size: 9, bold: true, right: true });
    l.text(m.columns.deductible, COL.deductible, {
      size: 9,
      bold: true,
      right: true,
    });
    l.y -= 5;
    l.rule();
    l.y -= 12;
  };
  l.need(40);
  head();
  for (const r of m.rows) {
    l.need(r.description ? 28 : 16);
    l.text(r.date, COL.date, { size: 9 });
    l.text(r.document, COL.document, { size: 9 });
    l.text(r.received, COL.received, { size: 9, right: true });
    l.text(r.value, COL.value, { size: 9, right: true });
    l.text(r.deductible, COL.deductible, { size: 9, right: true });
    l.y -= 12;
    if (r.description) {
      for (const line of l.wrap(r.description, 8, COL.value - COL.document)) {
        l.text(line, COL.document, { size: 8, grey: true });
        l.y -= 10;
      }
    }
    l.y -= 2;
  }
  l.rule();
  l.y -= 12;
  l.text(m.totals.label, COL.date, { size: 9, bold: true });
  l.text(m.totals.received, COL.received, { size: 9, bold: true, right: true });
  l.text(m.totals.value, COL.value, { size: 9, bold: true, right: true });
  l.text(m.totals.deductible, COL.deductible, {
    size: 9,
    bold: true,
    right: true,
  });
  l.y -= 24;

  for (const s of m.statements) {
    l.paragraph(s);
    l.y -= 8;
  }
  l.y -= 6;
  for (const c of m.closing) {
    l.paragraph(c);
    l.y -= 4;
  }
}

function letterTexts(m: DonorLetterModel) {
  const out = [
    { text: m.organization.name, field: 'organization.name' },
    ...m.organization.address.map((text, i) => ({
      text,
      field: `organization.address[${i}]`,
    })),
    { text: m.donor.name, field: 'donor.name' },
    ...m.donor.address.map((text, i) => ({
      text,
      field: `donor.address[${i}]`,
    })),
    ...m.rows.flatMap((r, i) => [
      { text: r.document, field: `rows[${i}].document` },
      { text: r.description ?? '', field: `rows[${i}].description` },
    ]),
    { text: m.intro, field: 'intro' },
    ...m.statements.map((text, i) => ({ text, field: `statements[${i}]` })),
  ];
  return out.filter((x) => x.text);
}

export async function renderDonorLetter(
  m: DonorLetterModel,
  options: RenderOptions = {}
): Promise<RenderedPdf> {
  const fallback = planFontsFor(letterTexts(m), options.fontDirs ?? []);
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(`${m.subject}: ${m.donor.name}`);
  pdf.setProducer('Pacioli');
  pdf.setCreator('Pacioli');
  // A fixed date: the same letter gives the same bytes.
  const at = new Date(`${m.isoDate ?? m.date}T00:00:00Z`);
  if (!Number.isNaN(+at)) {
    pdf.setCreationDate(at);
    pdf.setModificationDate(at);
  }
  const embed = (file: string) =>
    pdf.embedFont(fs.readFileSync(file), { subset: true });
  const regularFile = fallback ?? path.join(BUNDLED_FONT_DIR, REGULAR);
  const boldFile = fallback ?? path.join(BUNDLED_FONT_DIR, BOLD);
  const regular = await embed(regularFile);
  const bold = boldFile === regularFile ? regular : await embed(boldFile);
  const layout = new LetterLayout(
    pdf,
    regular,
    bold,
    fontkitFont(regularFile) ??
      fontkitFont(path.join(BUNDLED_FONT_DIR, REGULAR))!,
    m
  );
  lay(m, layout);
  const bytes = await pdf.save({ useObjectStreams: false });
  return {
    bytes,
    pages: layout.pages,
    texts: layout.texts,
    fonts: [...new Set([regularFile, boldFile])].map((f) => path.basename(f)),
  };
}
