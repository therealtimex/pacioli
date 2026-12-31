/**
 * Issue 403: a VAT return as it was filed, recorded by the owner on the VAT
 * return's page (agent-tools/vat/setVatFiled.ts gives the page and takes the
 * record). What stands beside the typed figures is only shown before saving:
 * the server works it out again and refuses what the page didn't show.
 */
import type {
  FiledAnswers,
  FiledCanBe,
  FiledCounted,
  FiledPlace,
  FiledWay,
} from './vatFiledFor';

export const FILED_LINES = [
  '40',
  '40b',
  '43',
  '42',
  '24a',
  '37',
  '38',
] as const;
export type FiledLine = typeof FILED_LINES[number];
export type FiledFigures = Partial<Record<FiledLine, string>>;
export type FiledKind =
  | 'first'
  | 'resent'
  | 'supplementary'
  | 'corrected'
  | 'undone';

export interface FiledAsks {
  '24a': boolean;
  /** What Pacioli named for the line; null: nothing. */
  '37': string | null;
  '38': string | null;
}

/** Pacioli's own return: [36] less [22] and [39a], and what it asks for. */
export interface FiledBeside {
  /** [22] isn't known: `net` is without it (issue 419). */
  asks22?: boolean;
  net: string;
  asks: FiledAsks;
  /** All that Pacioli has for them; not given where it can't tell. */
  most?: { '37': string; '38': string };
  /** Of [37], a passenger car's part: it needs no answer. */
  car37?: string;
  /** What [37] and [38] can be for. */
  canBe?: FiledCanBe[];
  /** The figures that count without an answer. */
  unasked?: FiledCounted[];
}

export interface FiledRecord {
  record: number;
  filedOn: string;
  figures: FiledFigures;
  by: string;
  first?: { record: number; filedOn: string; figures: FiledFigures };
}

/** A payment slip of a customs declaration, for the owner's answer. */
export interface FiledSlip {
  slip: string;
  declaration: string;
  slipNo: string;
  day: string;
  vat: string;
  /** Of it, what other filed returns have. */
  elsewhere: string;
  atMost: string;
  /** What this return's [24a] had of it; null: not answered. */
  answer: string | null;
}

/** Issue 470: a journal entry that is asked about, or answered for. */
export interface FiledEntry {
  of: string;
  name: string;
  /** Of the return that it is in. */
  period: string;
  cancelled: boolean;
  /** Whether the owner can say that no return for the period had its VAT. */
  canNever: boolean;
  /** The later returns that have something for it. */
  on: { period: string; line: string; amount: string }[];
  say: {
    words: { en: string; vi: string; pl: string };
    names?: Record<string, string>;
  }[];
  /** The owner's answer, while it holds. */
  answer?: { say: string; by: string; at: string | null; reason: string };
  /** Goes back with an answer: what the page showed. */
  shown: string;
}

/** GET /api/view/vat-filed. */
export interface VatFiledPage {
  period: string;
  ended: boolean;
  to: string;
  today: string;
  /** The last day to file it; null: not known. */
  dueOn: string | null;
  /** Before July 2026, or before the books: only [43] is recorded. */
  only43: boolean;
  record: FiledRecord | null;
  /** A record that can't be used any more, and why. */
  leftOut: string | null;
  /** Another recorded period that has a part of this one. */
  overlaps: string | null;
  notAPeriod: boolean;
  /** The period before, when no return is recorded for it. */
  before: string | null;
  now: FiledBeside | null;
  /** As it was when the record was saved. */
  then: FiledBeside | null;
  difference: { net: string; imports: string; rest: string } | null;
  /** Those that the figures don't tell, and those answered. */
  slips?: FiledSlip[];
  /** What the recorded [37] and [38] count for, and what of them is open. */
  countedFor?: FiledCounted[];
  entries?: FiledEntry[];
  /** Answers that the record of this return speaks against. */
  speaksAgainst?: {
    of: string;
    paper?: FiledCanBe['paper'];
    say: {
      words: { en: string; vi: string; pl: string };
      names?: Record<string, string>;
      amounts?: Record<string, string>;
    }[];
  }[];
}

/** The body of POST /api/approvals/settings `vatFiled`. */
export interface VatFiledBody {
  period: string;
  kind: FiledKind;
  record?: number;
  filedOn?: string;
  figures?: FiledFigures;
  shown?: { '40': string; '43': string };
  /** [22] as filed, where the books can't say it (issue 419). */
  carriedForwardIn?: string;
  slips?: { slip: string; vat: string | null }[];
  /** null: the owner doesn't know. Left out: nothing was asked. */
  answers?: FiledAnswers;
  dueDayMoved?: boolean;
}

/** The body of POST /api/approvals/settings `vatAnswered`. */
export interface VatAnsweredBody {
  period: string;
  record?: number;
  answers?: FiledAnswers;
  places?: {
    of: string;
    period: string;
    way: FiledWay;
    at: FiledPlace;
    in?: string;
  }[];
  /** Issue 470: goes by itself. */
  reviewed?: { of: string; say: string; nothingToDo?: boolean; shown: string };
}

const above = (n: bigint) => (n > 0n ? n : 0n);

/** Whole đồng of what the server gives, such as "-120000.00". */
export function dongOf(v: string | null | undefined): bigint {
  const m = /^(-?)(\d+)/.exec(String(v ?? '').trim());
  return m ? BigInt(m[2]) * (m[1] ? -1n : 1n) : 0n;
}

/** Whole đồng as typed, also with separators; [24a] can be below zero. */
export function typedDong(text: string, signed = false): bigint | null {
  const v = text.replace(/[\s.,'\u00a0\u202f]/g, '').replace(/^\u2212/, '-');
  return (signed ? /^-?\d{1,15}$/ : /^\d{1,15}$/).test(v) ? BigInt(v) : null;
}

/** Pacioli's [40] and [43], with the other lines as they were filed. */
export function besideFiled(
  net: string,
  f: Partial<Record<FiledLine, bigint | null>>
): { '40': bigint; '43': bigint } {
  const own = dongOf(net) + (f['37'] ?? 0n) - (f['38'] ?? 0n);
  return {
    '40': above(own) - (f['40b'] ?? 0n),
    '43': above(-own) - (f['42'] ?? 0n),
  };
}

/** A further return: by the last day it takes the first one's place. */
export const furtherKind = (
  p: Pick<VatFiledPage, 'dueOn' | 'record'>,
  filedOn: string,
  moved: boolean
): 'resent' | 'supplementary' =>
  !p.record?.first && (!p.dueOn || filedOn <= p.dueOn || moved)
    ? 'resent'
    : 'supplementary';
