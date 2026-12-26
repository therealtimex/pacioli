/**
 * Issue 376: a paper or a file that leaves a copy says so.
 *
 * - Every page of every PDF has the copy's line at its top: "COPY 7bd2 ·
 *   Test copy · Not your books". `savePdf` (pdfEngine.ts), which every PDF
 *   is saved through, draws it, and can't be called without saying whether
 *   there is one.
 * - A file's name begins with `COPY-7bd2-`. Its columns stay as they are:
 *   other programs read them.
 *
 * The band on the page says the same (ui: `copy.band.*`).
 */
import type { Fyo } from 'fyo';
import path from 'path';
import { PDFDocument, PDFFont, rgb } from 'pdf-lib';
import { companyCopy, copyView } from '../companyCopy';
import type { CompanyCopyView } from '../viewTypes';
import { PrintLanguage, printLanguage } from './language';
import {
  BOLD,
  BUNDLED_FONT_DIR,
  embedPdfFont,
  fontkitFont,
  nfc,
} from './pdfEngine';

export type PrintedCopy = Pick<CompanyCopyView, 'id' | 'name' | 'undecided'> & {
  /** The company's: for a paper that has none of its own. */
  language: PrintLanguage;
};

/** For the files made from this company file now; null: the books. */
export async function printedCopy(fyo: Fyo): Promise<PrintedCopy | null> {
  const copy = copyView(await companyCopy(fyo));
  if (!copy) return null;
  const { id, name, undecided } = copy;
  const country = fyo.singles.SystemSettings?.countryCode;
  return {
    id,
    name,
    ...(undecided ? { undecided } : {}),
    language: printLanguage(country),
  };
}

export function copyFileName(copy: PrintedCopy | null, name: string): string {
  return copy?.id ? `COPY-${copy.id}-${name}` : name;
}

export const COPY_WORDS: Record<
  PrintLanguage,
  { copy: string; not: string; open: string; unsure: string }
> = {
  en: {
    copy: 'COPY',
    not: 'Not your books',
    open: 'Decision needed · File and place do not match',
    unsure: 'Not known: a copy, or your books',
  },
  vi: {
    copy: 'BẢN SAO',
    not: 'Không phải sổ kế toán của bạn',
    open: 'Cần quyết định · Tệp và vị trí không khớp',
    unsure: 'Chưa rõ: bản sao hay sổ kế toán của bạn',
  },
  pl: {
    copy: 'KOPIA',
    not: 'To nie są Twoje księgi',
    open: 'Potrzebna decyzja · Plik i miejsce nie pasują do siebie',
    unsure: 'Nie wiadomo: kopia czy Twoje księgi',
  },
};

const SIZE = 8;
const LINE = 11;
/** The baseline under a page's top edge: inside every A4 and Letter margin. */
const DOWN = 20;
/** Under this width it is a till receipt, which has no margin to write in. */
const NARROW = 300;

/** As much of `text` as fits, with "…" for the rest. */
function fitted(font: PDFFont, text: string, width: number): string {
  const wide = (t: string) => font.widthOfTextAtSize(t, SIZE) > width;
  if (!wide(text)) return text;
  const chars = [...text];
  while (chars.length && wide(`${chars.join('').trimEnd()}…`)) chars.pop();
  return `${chars.join('').trimEnd()}…`;
}

/** The lines for a page `width` wide between its sides. */
function copyLines(
  copy: PrintedCopy,
  language: PrintLanguage,
  font: PDFFont,
  width: number,
  narrow: boolean
): string[] {
  const words = COPY_WORDS[language];
  if (!copy.id)
    return (copy.undecided === 'booksInCopyPlace' ? words.open : words.unsure)
      .split(narrow ? ' · ' : '\n')
      .map((t) => fitted(font, t, width));
  const is = `${words.copy} ${copy.id}`;
  // A name this font can't write is left out: the id says which copy it is,
  // and a paper is never refused, or drawn with blank boxes, for it.
  const glyphs = fontkitFont(path.join(BUNDLED_FONT_DIR, BOLD));
  const whole = nfc(copy.name ?? '');
  const name = [...whole].every((c) =>
    glyphs?.hasGlyphForCodePoint(c.codePointAt(0)!)
  )
    ? whole
    : '';
  if (narrow)
    return [is, words.not, name]
      .filter(Boolean)
      .map((t) => fitted(font, t, width));
  const round = `${is} ·  · ${words.not}`;
  const room = width - font.widthOfTextAtSize(round, SIZE);
  return [
    [is, name && fitted(font, name, room), words.not]
      .filter(Boolean)
      .join(' · '),
  ];
}

/** Draws the copy's line on every page there is. */
export async function stampCopy(
  pdf: PDFDocument,
  copy: PrintedCopy,
  language: PrintLanguage
): Promise<void> {
  const font = await embedPdfFont(pdf, path.join(BUNDLED_FONT_DIR, BOLD));
  for (const page of pdf.getPages()) {
    const { width, height } = page.getSize();
    const narrow = width < NARROW;
    const side = narrow ? 10 : 36;
    const lines = copyLines(copy, language, font, width - 2 * side, narrow);
    let y = height - DOWN;
    if (narrow) {
      // Room above what is there: a page is measured from its foot.
      page.setHeight(height + lines.length * LINE + 4);
      y = page.getHeight() - LINE;
    }
    for (const text of lines) {
      page.drawText(text, {
        x: (width - font.widthOfTextAtSize(text, SIZE)) / 2,
        y,
        size: SIZE,
        font,
        color: rgb(0.7, 0.1, 0.1),
      });
      y -= LINE;
    }
  }
}
