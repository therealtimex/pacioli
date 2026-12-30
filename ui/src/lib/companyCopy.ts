/**
 * Issue 376: this company file is a copy, or nobody has decided yet whether
 * it is: what the pages, the printed pages and the files' names say. The
 * server refuses what a copy may not do; this only shows it. The papers
 * Pacioli makes itself say the same (agent-tools/print/copyStamp.ts).
 */
import type {
  CompanyCopyView,
  InCopyView,
  PostedAsCopyView,
} from '../../../agent-tools/viewTypes';

export type { CompanyCopyView, InCopyView, PostedAsCopyView };
type Tr = (key: string, params?: Record<string, string | number>) => string;

/** GET /api/company-copy, and what each act on it answers. */
export interface CompanyFileView {
  companyCopy: CompanyCopyView | null;
  mark: null | {
    id: string;
    name: string;
    reason: string;
    by: string;
    at: string;
    documents: 'try' | 'read';
  };
  /** The company has passkeys: its copy can only be read. */
  passkeys: boolean;
  /** Made the books, it gets new keys: a copy knows those in use. */
  booksNeedNewKeys: boolean;
  /** Posted while this file was a copy; null for one that never was. */
  wasCopy: PostedAsCopyView | null;
  /**
   * What making it the books would leave; null for the books. Nothing is
   * posted as a copy in a file that has no mark.
   */
  leaves: null | {
    posted: number;
    lastDate: string | null;
    onTheirWay: number;
    einvoicing: boolean;
  };
}
export interface NewKeys {
  approverToken: string;
  agentToken: string;
}

/** The first line: which copy, or what is not known; '' for the books. */
export function copyLine(c: CompanyCopyView | null, t: Tr): string {
  if (!c) return '';
  if (c.id)
    return [t('copy.band.copy', { id: c.id }), c.name, t('copy.band.not')]
      .filter(Boolean)
      .join(' · ');
  return t(
    c.undecided === 'booksInCopyPlace' ? 'copy.band.open' : 'copy.band.unsure'
  );
}

/** The owner has to say which it is; what can't be read is no choice. */
export const toDecide = (c: CompanyCopyView | null): boolean =>
  c?.undecided === 'copyInBooksPlace' || c?.undecided === 'booksInCopyPlace';

/** A file that leaves a copy says so in its name, once. */
export function copyFileName(c: CompanyCopyView | null, name: string): string {
  const front = c?.id ? `COPY-${c.id}-` : '';
  return name.startsWith(front) ? name : front + name;
}

/** A copy's refusals, by the server's code, in the page's words. */
export const COPY_REFUSALS: Record<string, string> = {
  COMPANY_COPY_READ_ONLY: 'copy.refused.readOnly',
  COMPANY_COPY_SENDS_NOTHING: 'copy.refused.sendsNothing',
  COMPANY_COPY_PASSKEYS_IN_BOOKS: 'device.inBooks',
};
/** Why an act on the mark was refused (`details.reason`). */
export const COPY_ACT_REFUSALS: Record<string, string> = {
  keys_in_env: 'companies.refused.keysInEnv',
  PASSKEYS: 'copy.waits.passkeys',
  COPY_KEYS: 'copy.refused.copyKeys',
  MARKED: 'copy.refused.changed',
  NOT_MARKED: 'copy.refused.changed',
  DECIDED: 'copy.refused.changed',
  UNDECIDED: 'copy.refused.changed',
  placeUnreadable: 'copy.undecided.placeUnreadable',
  markUnreadable: 'copy.undecided.markUnreadable',
};
export function copyActRefusal(err: unknown): string | null {
  const e = err as { code?: unknown; details?: { reason?: unknown } } | null;
  const reason = e?.details?.reason;
  if (typeof reason === 'string') return COPY_ACT_REFUSALS[reason] ?? null;
  // New keys asked through a web server: the server's own code.
  return typeof e?.code === 'string' ? KEYS_REFUSALS[e.code] ?? null : null;
}

const KEYS_REFUSALS: Record<string, string> = {
  keys_through_web_server: 'companies.refused.keysThroughWebServer',
  key_release_used: 'companies.refused.releaseUsed',
};

/** Text as a CSS string: every other character by its number. */
const cssText = (text: string): string =>
  `"${[...text]
    .map((c) =>
      /[A-Za-z0-9 ]/.test(c) ? c : `\\${c.codePointAt(0)!.toString(16)} `
    )
    .join('')}"`;

/**
 * The browser's own print: the line in every page's top margin. A browser
 * without margin boxes gets it large and faint across each page (CopyBand's
 * `copy-watermark`), so that it never covers a figure. A paper printed from
 * Pacioli's PDF (PdfPrint) has the line in it already.
 */
export const printRules = (line: string): string => `
@page { @top-center { content: ${cssText(line)}; font: bold 8pt sans-serif; } }
@page copy-stamped { @top-center { content: none; } }
@media print {
  body.pdf-printing {
    page: copy-stamped;
  }
}`;

/** What the types of this TypeScript don't know yet. */
type Sheet = CSSStyleSheet & { replaceSync(text: string): void };
type Adopting = Document & { adoptedStyleSheets?: CSSStyleSheet[] };

let sheet: Sheet | null = null;
/** Whether this browser puts text in a printed page's margin. */
export function marginBoxes(): boolean {
  try {
    const s = new CSSStyleSheet() as Sheet;
    s.replaceSync(printRules('x'));
    return /top-center/.test(s.cssRules[0]?.cssText ?? '');
  } catch {
    return false;
  }
}
/** '' takes it away. A constructed sheet, which the page's policy allows. */
export function setPrintedLine(line: string): void {
  if (typeof document === 'undefined' || (!sheet && !line)) return;
  const page = document as Adopting;
  if (!page.adoptedStyleSheets) return;
  try {
    if (!sheet) {
      sheet = new CSSStyleSheet() as Sheet;
      page.adoptedStyleSheets = [...page.adoptedStyleSheets, sheet];
    }
    sheet.replaceSync(line ? printRules(line) : '');
  } catch {
    /* the watermark is there instead (marginBoxes) */
  }
}
