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
/** What another VND rate changed of a document: `rate/SalesInvoice/SI-0001`. */
export const RATE_OF = 'rate/';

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

/**
 * Issue 470: a changed rate is stored as something that isn't in Pacioli, and
 * beside it which document it is of. A version before that reads the first
 * alone: it would count a document of that name off the period's amounts. Only
 * these fields are stored: a new one of AnswerPart has to be added here.
 */
const stored = ({ of, period, way, vat }: AnswerPart) =>
  of.startsWith(RATE_OF)
    ? {
        ...{ of: ELSE, period: '', way, vat },
        rate: { of: of.slice(RATE_OF.length), period },
      }
    : { of, period, way, vat };
export const toStore = (answers: FiledAnswers) =>
  Object.fromEntries(
    Object.entries(answers).map(([line, parts]) => [line, parts?.map(stored)])
  );

function partOf(given: unknown): AnswerPart | null {
  const x = (given ?? {}) as Record<string, unknown>;
  const rate = x.of === ELSE ? (x.rate as Record<string, unknown>) : null;
  const { of, period, way, vat }: Record<string, unknown> =
    typeof rate?.of === 'string'
      ? { ...x, of: `${RATE_OF}${rate.of}`, period: rate.period }
      : x;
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

/** Whether a line of them has something that can't be read here. */
export function isAnswerUnread(detail: unknown): boolean {
  const given = (detail as { answers?: unknown } | null)?.answers;
  if (given === undefined || given === null) return false;
  if (typeof given !== 'object') return true;
  const its = given as Record<string, unknown>;
  const read = answersIn(detail) ?? {};
  return ASKED_LINES.some(
    (line) => (its[line] ?? null) !== null && !read[line]
  );
}

export const vatOf = (x: AnswerPart): Units => parseUnits(x.vat) ?? ZERO;

/** What the parts of a line come to: those of the other way are taken off. */
export const sumOf = (line: AskedLine, parts: AnswerPart[]): Units =>
  parts.reduce(
    (n, x) => (x.way === wayOf(line) ? n + vatOf(x) : n - vatOf(x)),
    ZERO
  );

/** The owner's later answer, an approver action of its own. */
export const ANSWER_VAT_FILED = 'answer_vat_filed';

/**
 * Which return has a document, where no [37] or [38] does:
 * - `own`: its own period's, in the ordinary lines, as first filed;
 * - `supplementary`: a supplementary return for its own period;
 * - `unrecorded`: a filed return that isn't recorded in Pacioli, by its
 *   period; it ends once that one is recorded;
 * - `none`: none of the returns that were recorded when it was said;
 * - `cannot`: a bill's VAT that can't be deducted at all;
 * - `open`: an earlier answer is taken back.
 */
export const PLACES = [
  'own',
  'supplementary',
  'unrecorded',
  'none',
  'cannot',
  'open',
] as const;
export type PlaceAt = typeof PLACES[number];
export interface AnswerPlace {
  of: string;
  period: string;
  way: Way;
  vat: string;
  at: PlaceAt;
  /** For `own` and `supplementary`: that period's record of then. */
  root?: number;
  /** For `unrecorded`: the period of that return. */
  in?: string;
  /**
   * Issue 427, for a sale on an account below 33311: the number of the record
   * that it was said beside. It doesn't hold beside another one.
   */
  beside?: number;
}
/** [37] and [38] of a return that was recorded when `none` was said. */
export interface SeenReturn {
  period: string;
  '37': string;
  '38': string;
}
/** A place that holds, with the returns it was said about. */
export interface HeldPlace extends AnswerPlace {
  seen: SeenReturn[];
}

export interface LaterAnswer {
  /** The return that `answers` is about, and the number of its record. */
  period: string;
  record: number;
  answers?: FiledAnswers;
  places: HeldPlace[];
}

/** What a later answer's detail says; null: nothing that can be read here. */
export function laterAnswerIn(detail: unknown): LaterAnswer | null {
  const x = (detail as { answered?: Record<string, unknown> } | null)?.answered;
  if (!x || typeof x !== 'object') return null;
  const seen = Array.isArray(x.seen) ? (x.seen as SeenReturn[]) : [];
  const places = (Array.isArray(x.places) ? x.places : []).flatMap(
    (p: unknown): HeldPlace[] => {
      const { at, root, in: by, beside } = (p ?? {}) as Record<string, unknown>;
      const part = partOf(p);
      return part &&
        (PLACES as readonly unknown[]).includes(at) &&
        (at === 'unrecorded') === (typeof by === 'string' && PERIOD.test(by))
        ? [
            {
              ...part,
              at: at as PlaceAt,
              ...(typeof root === 'number' ? { root } : {}),
              ...(at === 'unrecorded' ? { in: String(by) } : {}),
              ...(typeof beside === 'number' ? { beside } : {}),
              seen,
            },
          ]
        : [];
    }
  );
  return {
    period: String(x.period ?? ''),
    record: Number(x.record ?? 0),
    answers: answersIn(x),
    places,
  };
}
