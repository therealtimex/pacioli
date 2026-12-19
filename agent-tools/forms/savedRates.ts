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
 */
import type { Fyo } from 'fyo';
import {
  savedStatementRates,
  SavedStatementRate,
  StatementYearRate,
  STATEMENT_YEAR_RATES,
} from 'models/regionalModels/vn/vndStatementRates';
import { FiscalYear, previousFiscalYear } from './fiscalYear';
import type { TranslationInput } from './translate';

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
}

const latestDay = (days: (string | null)[]) =>
  days
    .filter((d): d is string => !!d)
    .sort()
    .slice(-1)[0] ?? null;

export async function savedYearInput(
  fyo: Fyo,
  fiscalYear: FiscalYear
): Promise<SavedYearInput> {
  const own = await savedStatementRates(fyo, fiscalYear.start);
  const before = await savedStatementRates(
    fyo,
    (
      await previousFiscalYear(fyo, fiscalYear)
    ).start
  );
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
  for (const r of [...spot, ...equity])
    used.push({
      input: r.input === 'spotRate' ? 'spotRates' : r.input,
      key: r.key,
      value: r.value,
      savedOn: r.savedOn,
    });
  return {
    fiscalYear,
    input,
    used,
    savedOn: latestDay(used.map((u) => u.savedOn)),
    replacedOn: latestDay(own.earlier.map((r) => r.savedOn)),
    earlier: own.earlier,
  };
}

/** #111 C2 (S3-7): savedWords in Vietnamese, for the CSV and PDF. */
export function savedWordsVi(saved: SavedYearInput): string {
  const day = (iso: string) =>
    `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
  const before = saved.used.some((u) => u.fromYearBefore)
    ? ' Tỷ giá đầu năm và tỷ giá so sánh là tỷ giá đã lưu cho năm trước.'
    : '';
  return `Tỷ giá do chủ doanh nghiệp lưu${
    saved.savedOn ? ` ngày ${day(saved.savedOn)}` : ''
  }${
    saved.replacedOn
      ? `, thay cho tỷ giá lưu ngày ${day(saved.replacedOn)}`
      : ''
  }.${before}`;
}

/** "Saved by the owner on …" for the rates line (lead LEAD-OK-C-D). */
export function savedWords(saved: SavedYearInput): string {
  const before = saved.used.some((u) => u.fromYearBefore)
    ? ` The year's opening and comparative rates are those saved for the year before.`
    : '';
  return `Rates saved by the owner${
    saved.savedOn ? ` on ${saved.savedOn}` : ''
  }${
    saved.replacedOn ? `, replacing rates saved on ${saved.replacedOn}` : ''
  }.${before}`;
}
