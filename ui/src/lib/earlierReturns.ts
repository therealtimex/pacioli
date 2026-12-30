/**
 * Issue 277, part 1b: what the owner enters of the tax returns of the five
 * years before, on the corporate income tax return's page. The arithmetic and
 * the reasons are the server's own (agent-tools/earlierReturns.ts), so the
 * preview says what the return will say.
 */
import { formatUnits, parseUnits } from '../../../agent-tools/decimal';
import {
  EARLIER_QUESTIONS,
  earlierEntryOf,
  earlierLossesTaken,
  earlierYears,
  OLDER,
} from '../../../agent-tools/earlierReturns';
import type {
  EarlierAnswer,
  EarlierFiled,
  EarlierQuestion,
  EarlierReturnsInput,
  EarlierStop,
} from '../../../agent-tools/earlierReturns';
import { formatAmount } from './money';
import type { Lang } from './money';
import { wholeDong } from './pitReturn';

export { EARLIER_QUESTIONS, OLDER };
export type { EarlierQuestion, EarlierReturnsInput, EarlierStop };

/** `earlierReturns` of get_cit_return's answer. */
export interface SavedEarlier {
  entry: EarlierReturnsInput;
  savedOn: string | null;
  savedBy: string;
  taken: string | null;
  lines: EarlierLine[];
  /** As EarlierStop, its amount as text. */
  stops: {
    why: EarlierStop['why'];
    year?: number;
    question?: string;
    answer?: string;
    amount?: string;
  }[];
}
/** A line of appendix 03-2: amounts as text. */
export interface EarlierLine {
  year: number;
  loss: string;
  before: string;
  now: string;
  left: string;
  lastYear: number;
  ends: string;
}

/** A year as typed. */
export interface TypedYear {
  year: number;
  filed: '' | EarlierFiled;
  c1: string;
  c2: string;
  isExempt: boolean;
  took: Record<string, string>;
}
export interface TypedEntry {
  years: TypedYear[];
  answers: Record<EarlierQuestion, '' | EarlierAnswer>;
}

/** In groups of three, as on the paper it is checked against. */
const grouped = (v: string, lang: Lang) =>
  parseUnits(v) === null ? v : formatAmount(v, 0, lang);

export function typedOf(
  year: number,
  saved?: EarlierReturnsInput | null,
  lang: Lang = 'en'
): TypedEntry {
  return {
    years: earlierYears(year).map((y) => {
      const r = saved?.returns.find((x) => x.year === String(y));
      return {
        year: y,
        filed: r?.filed ?? '',
        c1: grouped(r?.c1 ?? '', lang),
        c2: r?.c2 && r.c2 !== '0' ? grouped(r.c2, lang) : '',
        isExempt: !!r?.isExempt,
        took: Object.fromEntries(
          (r?.took ?? []).map((x) => [x.of, grouped(x.amount, lang)])
        ),
      };
    }),
    answers: Object.fromEntries(
      EARLIER_QUESTIONS.map((q) => [
        q,
        saved?.answers.find((a) => a.question === q)?.answer ?? '',
      ])
    ) as TypedEntry['answers'],
  };
}

/** Whole đồng; below zero as "-1,000", "−1.000" or "(1,000)". */
export function dongOf(typed: string, canBeNegative = false): string | null {
  const s = typed.trim();
  const inside = /^\((.*)\)$/.exec(s) ?? /^[-−–](.*)$/.exec(s);
  if (inside && !canBeNegative) return null;
  const n = wholeDong(inside ? inside[1] : s, 18);
  return n === null ? null : inside && n !== '0' ? `-${n}` : n;
}

/** [C1] − [C2] as text; null while [C1] isn't an amount. */
export function resultOfTyped(y: TypedYear): string | null {
  if (y.filed !== 'filed') return null;
  const c1 = dongOf(y.c1, true);
  const c2 = y.c2.trim() ? dongOf(y.c2) : '0';
  if (c1 === null || c2 === null) return null;
  return formatUnits((parseUnits(c1) ?? 0n) - (parseUnits(c2) ?? 0n), 0);
}
const isLoss = (y: TypedYear) => !!resultOfTyped(y)?.startsWith('-');
export const isProfit = (y: TypedYear) => {
  const net = resultOfTyped(y);
  return net !== null && net !== '0' && !net.startsWith('-');
};
/** The losses a year's return can name: those entered here, then the older. */
export const lossesFor = (entry: TypedEntry, y: TypedYear): string[] =>
  isProfit(y)
    ? [
        ...entry.years
          .filter((x) => x.year < y.year && isLoss(x))
          .map((x) => String(x.year)),
        OLDER,
      ]
    : [];

/** What can't be read, by field: `2021.c1`, `2022.took.2021`. */
export function unreadOf(entry: TypedEntry): string[] {
  const out: string[] = [];
  for (const y of entry.years) {
    if (y.filed !== 'filed') continue;
    if (dongOf(y.c1, true) === null) out.push(`${y.year}.c1`);
    if (y.c2.trim() && dongOf(y.c2) === null) out.push(`${y.year}.c2`);
    for (const of of lossesFor(entry, y))
      if (y.took[of]?.trim() && dongOf(y.took[of]) === null)
        out.push(`${y.year}.took.${of}`);
  }
  return out;
}

/** What is sent. A year or an answer not given isn't in it. */
export function inputOf(entry: TypedEntry): EarlierReturnsInput {
  return {
    returns: entry.years.flatMap((y): EarlierReturnsInput['returns'] => {
      if (!y.filed) return [];
      const year = String(y.year);
      if (y.filed !== 'filed') return [{ year, filed: y.filed }];
      return [
        {
          year,
          filed: y.filed,
          c1: dongOf(y.c1, true),
          c2: y.c2.trim() ? dongOf(y.c2) : '0',
          ...(y.isExempt ? { isExempt: true } : {}),
          took: lossesFor(entry, y).flatMap((of) => {
            const amount = y.took[of]?.trim() ? dongOf(y.took[of]) : null;
            return amount && amount !== '0' ? [{ of, amount }] : [];
          }),
        },
      ];
    }),
    answers: EARLIER_QUESTIONS.flatMap((question) => {
      const answer = entry.answers[question];
      return answer ? [{ question, answer }] : [];
    }),
  };
}

export interface EarlierPreview {
  taken: string;
  lines: EarlierLine[];
  /** Reasons to say in words: what is only not answered yet isn't one. */
  stops: EarlierStop[];
  /** Years and questions without an answer yet. */
  open: { years: number[]; questions: EarlierQuestion[] };
}
/** What the return would take off, from what is typed. */
export function previewOf(
  year: number,
  /** [C1] of this year's return. */
  profit: string,
  entry: TypedEntry
): EarlierPreview {
  const unread = unreadOf(entry);
  const open = {
    years: entry.years
      .filter((y) => !y.filed || unread.some((u) => u.startsWith(`${y.year}.`)))
      .map((y) => y.year),
    questions: EARLIER_QUESTIONS.filter((q) => !entry.answers[q]),
  };
  const got = earlierLossesTaken(
    year,
    parseUnits(profit) ?? 0n,
    earlierEntryOf(inputOf(entry))
  );
  const text = (v: bigint) => formatUnits(v, 0);
  return {
    taken: text(got.taken),
    lines: got.lines.map((l) => ({
      ...l,
      loss: text(l.loss),
      before: text(l.before),
      now: text(l.now),
      left: text(l.left),
      ends: text(l.ends),
    })),
    stops: got.stops.filter((s) =>
      s.why === 'missing'
        ? !open.years.includes(s.year)
        : s.why !== 'question' || !open.questions.includes(s.question)
    ),
    open,
  };
}

/** Asked before saving: is this what stands on the return? */
export type EarlierCheck =
  | { kind: 'overLoss'; year: number; of: string; took: string; loss: string }
  | { kind: 'together'; year: number; total: string };
export function checksOf(entry: TypedEntry): EarlierCheck[] {
  const out: EarlierCheck[] = [];
  const used: Record<string, bigint> = {};
  for (const y of entry.years) {
    const of = lossesFor(entry, y);
    let total = 0n;
    for (const k of of) {
      const v = parseUnits(dongOf(y.took[k] ?? '') ?? '0') ?? 0n;
      total += v;
      if (k === OLDER || v === 0n) continue;
      used[k] = (used[k] ?? 0n) + v;
      const from = entry.years.find((x) => String(x.year) === k);
      const loss = -(parseUnits((from && resultOfTyped(from)) ?? '0') ?? 0n);
      if (used[k] > loss)
        out.push({
          kind: 'overLoss',
          year: y.year,
          of: k,
          took: formatUnits(used[k], 0),
          loss: formatUnits(loss, 0),
        });
    }
    if (total > 0n)
      out.push({
        kind: 'together',
        year: y.year,
        total: formatUnits(total, 0),
      });
  }
  return out;
}
