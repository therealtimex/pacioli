/**
 * Pacioli (#111 C, task vn11): a fiscal year's statements in VND at the
 * rates the owner saved (models/regionalModels/vn/vndStatementRates.ts).
 *
 * - The year's own rates, its movements' days and its equity at the start.
 * - Product/UX PRODUCTUX-18 S3-1: what the year before saved fills this
 *   year's comparatives when this year has none of its own: its closing
 *   rate is this year's opening, its average the comparative average, its
 *   opening the comparative opening. One day's rate is never typed twice.
 * - S2-2: a movement takes the rate saved for its own day only.
 * - S3-5: equity at the start carries the books' amount it was saved
 *   against.
 * - C3 (LEAD-OK-C3): equity at the start the owner hasn't saved is worked
 *   out from the year before's B01-DN in VND (its equity at the year's end,
 *   account by account), when that year's rates are complete; never stored.
 *   What the owner saved wins; a saved figure that differs carries the
 *   worked-out one beside it (`workedOut`). A year whose rates aren't
 *   complete stops the chain, and is named (`chainStops`).
 */
import type { Fyo } from 'fyo';
import { booksCurrency } from 'models/regionalModels/vn/vndFigures';
import {
  savedStatementRates,
  SavedStatementRate,
  StatementYearRate,
  STATEMENT_YEAR_RATES,
} from 'models/regionalModels/vn/vndStatementRates';
import { findForm } from 'regional/forms';
import { AgentToolError } from '../errors';
import { FiscalYear, previousFiscalYear } from './fiscalYear';
import { makeTranslator } from './translate';
import type { TranslationInput } from './translate';

/** C3: how far back equity at the start is worked out (as `years`). */
export const CHAIN_YEARS = 20;

/** This year's rate, from the year before's. */
const FROM_YEAR_BEFORE: Partial<Record<StatementYearRate, StatementYearRate>> =
  {
    openingRate: 'closingRate',
    comparativeAverageRate: 'averageRate',
    comparativeOpeningRate: 'openingRate',
  };

export interface UsedRate {
  input: string;
  key: string;
  value: string;
  savedOn: string | null;
  /** Saved for the year before (S3-1), not for this one. */
  fromYearBefore?: true;
  /** C3: equity at the start worked out from this year's statement. */
  fromStatement?: { fromDate: string; toDate: string };
  /** C3 (Q2): saved, and the year before's statement gives this instead. */
  workedOut?: string;
}

export interface SavedYearInput {
  fiscalYear: FiscalYear;
  input: TranslationInput;
  used: UsedRate[];
  /** The day of the latest save in use: what the rates line says. */
  savedOn: string | null;
  /** When values now replaced were saved (the latest such day), or null. */
  replacedOn: string | null;
  /** Earlier values, replaced since: read-only history. */
  earlier: SavedStatementRate[];
  /**
   * C3: the year whose rates aren't complete, so equity at the start isn't
   * worked out (null when it is, or nothing stops it).
   */
  chainStops: FiscalYear | null;
}

/** C3: the year before's equity at its end, or the year that stops it. */
async function workedOutEquity(
  fyo: Fyo,
  prev: FiscalYear,
  prevHasRates: boolean,
  depth: number
): Promise<
  | { from: FiscalYear; equity: { account: string; amount: string }[] }
  | { stops: FiscalYear | null }
> {
  if (depth >= CHAIN_YEARS) return { stops: null };
  if (!prevHasRates) return { stops: prev };
  const before = await savedYearInput(fyo, prev, depth + 1);
  const b01 = findForm('VN-B01-DN');
  if (!b01) return { stops: null };
  try {
    const t = await makeTranslator(
      fyo,
      b01,
      { asOf: prev.end },
      before.input,
      booksCurrency(fyo)
    );
    return { from: prev, equity: t.equityAtEnd?.() ?? [] };
  } catch (e) {
    if (!(e instanceof AgentToolError)) throw e;
    const d = e.details as {
      reason?: string;
      missing?: { input: string }[];
    } | null;
    // Only its own equity at the start missing: the chain stopped earlier.
    const onlyEquity =
      d?.reason === 'TRANSLATION_RATES_MISSING' &&
      !!d.missing?.length &&
      d.missing.every((m) => m.input === 'equityAtStart');
    return {
      stops: onlyEquity && before.chainStops ? before.chainStops : prev,
    };
  }
}

const latestDay = (days: (string | null)[]) =>
  days
    .filter((d): d is string => !!d)
    .sort()
    .slice(-1)[0] ?? null;

export async function savedYearInput(
  fyo: Fyo,
  fiscalYear: FiscalYear,
  depth = 0
): Promise<SavedYearInput> {
  const own = await savedStatementRates(fyo, fiscalYear.start);
  const prev = await previousFiscalYear(fyo, fiscalYear);
  const before = await savedStatementRates(fyo, prev.start);
  const input: TranslationInput = { exactSpotDays: true };
  const used: UsedRate[] = [];
  const ownRate = (k: StatementYearRate) =>
    own.current.find((r) => r.input === k);
  for (const k of STATEMENT_YEAR_RATES) {
    const mine = ownRate(k);
    const from = FROM_YEAR_BEFORE[k];
    const theirs =
      !mine && from ? before.current.find((r) => r.input === from) : undefined;
    const row = mine ?? theirs;
    if (!row) continue;
    input[k] = row.value;
    used.push({
      input: k,
      key: '',
      value: row.value,
      savedOn: row.savedOn,
      ...(theirs ? { fromYearBefore: true as const } : {}),
    });
  }
  const spot = own.current.filter((r) => r.input === 'spotRate');
  if (spot.length)
    input.spotRates = spot.map((r) => ({ date: r.key, rate: r.value }));
  const equity = own.current.filter((r) => r.input === 'equityAtStart');
  if (equity.length)
    input.equityAtStart = equity.map((r) => ({
      account: r.key,
      amount: r.value,
      ...(r.books !== null ? { books: r.books } : {}),
    }));
  // C3: the year before's statement, for what isn't saved and beside
  // what is.
  const chain = await workedOutEquity(
    fyo,
    prev,
    before.current.length > 0,
    depth
  );
  const worked = new Map(
    'equity' in chain ? chain.equity.map((e) => [e.account, e.amount]) : []
  );
  for (const r of [...spot, ...equity]) {
    const other = r.input === 'equityAtStart' ? worked.get(r.key) : undefined;
    used.push({
      input: r.input === 'spotRate' ? 'spotRates' : r.input,
      key: r.key,
      value: r.value,
      savedOn: r.savedOn,
      ...(other !== undefined && other !== r.value ? { workedOut: other } : {}),
    });
  }
  if ('equity' in chain) {
    const from = { fromDate: chain.from.start, toDate: chain.from.end };
    for (const [account, amount] of worked) {
      if (equity.some((r) => r.key === account)) continue;
      (input.equityAtStart ??= []).push({ account, amount });
      used.push({
        input: 'equityAtStart',
        key: account,
        value: amount,
        savedOn: null,
        fromStatement: from,
      });
    }
  }
  return {
    fiscalYear,
    input,
    used,
    savedOn: latestDay(used.map((u) => u.savedOn)),
    replacedOn: latestDay(own.earlier.map((r) => r.savedOn)),
    earlier: own.earlier,
    chainStops: 'stops' in chain ? chain.stops : null,
  };
}

/** #111 C2 (S3-7): savedWords in Vietnamese, for the CSV and PDF. */
export function savedWordsVi(saved: SavedYearInput): string {
  const before = saved.used.some((u) => u.fromYearBefore)
    ? ' Tỷ giá đầu năm và tỷ giá so sánh là tỷ giá đã lưu cho năm trước.'
    : '';
  const st = saved.used.find((u) => u.fromStatement)?.fromStatement;
  const fromStatement = st
    ? ` Vốn chủ sở hữu đầu năm được tính từ báo cáo bằng VND của năm ${st.fromDate} – ${st.toDate}.`
    : '';
  return `Tỷ giá do chủ doanh nghiệp lưu${
    saved.savedOn ? ` ngày ${saved.savedOn}` : ''
  }${
    saved.replacedOn ? `, thay cho tỷ giá lưu ngày ${saved.replacedOn}` : ''
  }.${before}${fromStatement}`;
}

/** "Saved by the owner on …" for the rates line (lead LEAD-OK-C-D). */
export function savedWords(saved: SavedYearInput): string {
  const before = saved.used.some((u) => u.fromYearBefore)
    ? ` The year's opening and comparative rates are those saved for the year before.`
    : '';
  const st = saved.used.find((u) => u.fromStatement)?.fromStatement;
  const fromStatement = st
    ? ` Equity at the start is worked out from the statement in VND for ${st.fromDate} – ${st.toDate}.`
    : '';
  return `Rates saved by the owner${
    saved.savedOn ? ` on ${saved.savedOn}` : ''
  }${
    saved.replacedOn ? `, replacing rates saved on ${saved.replacedOn}` : ''
  }.${before}${fromStatement}`;
}
