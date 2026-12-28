/**
 * What the owner says a filed [37] or [38] was for (issue 403). Each is one
 * figure on the form, so nobody but the owner knows it: Pacioli doesn't guess.
 * The answers are kept, signed, in the detail of the act that saved them. They
 * change what is named of a return, never [22], [40] or [43].
 */
import { parseUnits, Units, ZERO } from '../decimal';

export type Way = 'favour' | 'against';
export type AskedLine = '37' | '38';
export const ASKED_LINES: AskedLine[] = ['37', '38'];
export const lineOf = (way: Way): AskedLine => (way === 'favour' ? '38' : '37');
export const wayOf = (line: AskedLine): Way =>
  line === '38' ? 'favour' : 'against';

/** Something that isn't in Pacioli. */
export const ELSE = 'else';
/** VAT on imports without papers, and the slips of declared ones. */
export const IMPORTS = 'imports';
export const SLIPS = 'slips';

/** One thing that a line was for. */
export interface AnswerPart {
  /** A document, `PurchaseInvoice/PI-0001`, or a line without one. */
  of: string;
  /** The period it belongs to; empty for what has none. */
  period: string;
  /** The other way than its line's: taken off, as it was filed net. */
  way: Way;
  /** Whole đồng, above 0. */
  vat: string;
}
export type FiledAnswers = Partial<Record<AskedLine, AnswerPart[]>>;

const PERIOD = /^\d{4}-(0[1-9]|1[0-2]|Q[1-4])$/;
const bare = (of: string) => [ELSE, IMPORTS, SLIPS].includes(of);

function partOf(x: unknown): AnswerPart | null {
  const { of, period, way, vat } = (x ?? {}) as Record<string, unknown>;
  if (typeof of !== 'string' || !of || typeof period !== 'string') return null;
  if (bare(of) ? period !== '' : !PERIOD.test(period)) return null;
  if (way !== 'favour' && way !== 'against') return null;
  if (typeof vat !== 'string' || !/^[1-9]\d{0,14}$/.test(vat)) return null;
  return { of, period, way, vat };
}

/**
 * The answers in an act's detail. A line with something that can't be read
 * here, as of a newer Pacioli, has no answer: then it is asked about.
 */
export function answersIn(detail: unknown): FiledAnswers | undefined {
  const given = (detail as { answers?: unknown } | null)?.answers;
  if (!given || typeof given !== 'object') return undefined;
  const out: FiledAnswers = {};
  for (const line of ASKED_LINES) {
    const its = (given as Record<string, unknown>)[line];
    if (!Array.isArray(its)) continue;
    const parts = its.map(partOf);
    if (parts.every((x): x is AnswerPart => !!x)) out[line] = parts;
  }
  return Object.keys(out).length ? out : undefined;
}

export const vatOf = (x: AnswerPart): Units => parseUnits(x.vat) ?? ZERO;

/** What the parts of a line come to: those of the other way are taken off. */
export const sumOf = (line: AskedLine, parts: AnswerPart[]): Units =>
  parts.reduce(
    (n, x) => (x.way === wayOf(line) ? n + vatOf(x) : n - vatOf(x)),
    ZERO
  );
