/**
 * Issue 309: the old books' trial balance as a file, before anything is
 * compared with it: which rows it has, whether it is whole, and what it says
 * about itself. Nothing is corrected and nothing is guessed: what doesn't add
 * up is told, and then the comparison can't end in "matches".
 *
 * The layout is the one the imports read (imports/trialBalance.ts), by the
 * columns' places. So the figures have to show that they are those columns:
 * in each row, opening and movements give the closing balance.
 */
import { parseCsv } from 'models/bank/csv';
import { csvLineIndex } from 'models/bank/csvSource';
import { SCALE, Units, ZERO, abs, parseUnits } from '../decimal';
import { parseSourceDate } from '../imports/nkc';
import {
  Hierarchy,
  TbParseResult,
  TbRow,
  inferHierarchy,
  parseTrialBalance,
} from '../imports/trialBalance';

export const FIGURES = [
  'openDr',
  'openCr',
  'periodDr',
  'periodCr',
  'closeDr',
  'closeCr',
] as const;
export type Figures = Record<typeof FIGURES[number], Units>;
export type Part = 'opening' | 'period' | 'closing';

/** What is wrong with the file: with any of these it never matches. */
export type FileProblem =
  /** Not a number, or an account that is listed twice. */
  | { kind: 'unreadable'; row: number; code: string; message: string }
  | { kind: 'twice'; code: string; rows: number[] }
  /** Opening and movements don't give its closing balance. */
  | { kind: 'row'; row: number; code: string; by: Units }
  /** Its sub-accounts in the file have another sum. */
  | { kind: 'parent'; code: string; part: Part; by: Units }
  /** Debit less credit over the top accounts: a row may be missing. */
  | { kind: 'sides'; part: Part; by: Units }
  /** A row with amounts and no account that isn't the file's total. */
  | { kind: 'left out'; row: number; text: string };

export interface OldFile {
  rows: TbRow[];
  hierarchy: Hierarchy;
  /** Most rows don't fit the layout: another one, or shifted columns. */
  isOtherLayout: boolean;
  problems: FileProblem[];
  /** Off by no more than rounding whole amounts explains, in the old books. */
  rounding: FileProblem[];
  /** Over the top accounts, for whoever has the old paper. */
  totals: Figures;
  /** The rows above the first account, as they are. */
  heading: string[];
  /** Dates in `heading`, in their order. */
  dates: string[];
  /** `heading` says that amounts are in thousands or millions. */
  unit: string | null;
}

const ONE = 10n ** BigInt(SCALE);
const EXACT = ONE / 1000n;
const isMemo = (code: string) => code.startsWith('0');
const openOf = (r: Figures) => r.openDr - r.openCr;
const closeOf = (r: Figures) => r.closeDr - r.closeCr;
const partOf: Record<string, Part> = {
  open: 'opening',
  periodDr: 'period',
  periodCr: 'period',
  close: 'closing',
};

/** The nearest account above `code` that has a row of its own. */
function rowAbove(
  code: string,
  { parentOf }: Hierarchy,
  codes: ReadonlySet<string>,
  existing: Map<string, string | null>
): string | null {
  const above = (c: string) => parentOf.get(c) ?? existing.get(c) ?? null;
  const seen = new Set([code]);
  for (let p = above(code); p && !seen.has(p); p = above(p)) {
    if (codes.has(p)) return p;
    seen.add(p);
  }
  return null;
}

/** "1, 2, 3 …" under the columns' names. */
const isColumnNumbers = (of: Units[]) =>
  of.length > 1 && of.every((u, i) => u === of[0] + BigInt(i) * ONE);

const UNIT =
  /(?:ngh[ìi]n|ng[àa]n|tri[ệe]u|1[.,]?000(?:[.,]?000)?)\s*(?:đồng|dong|đ\b|vn[dđ])|(?:thousands?|millions?)\b/iu;

/**
 * `existing`: the company's account codes and their parents' codes.
 * The caller refuses `isOtherLayout` and a file without accounts.
 */
export function readOldFile(
  content: string,
  existing: Map<string, string | null>,
  delimiter = ','
): OldFile {
  const grid = parseCsv(content, delimiter);
  const parsed: TbParseResult = parseTrialBalance(grid);
  const rows = parsed.rows;
  const hierarchy = inferHierarchy(rows, existing);
  const codes = new Set(rows.map((r) => r.code));
  const problems: FileProblem[] = [
    ...parsed.badRows.map((b) => ({ kind: 'unreadable' as const, ...b })),
    ...parsed.duplicates.map((d) => ({ kind: 'twice' as const, ...d })),
  ];
  const rounding: FileProblem[] = [];
  // Whole amounts were rounded one by one: each can be off by a half.
  const isWhole = rows.every((r) => FIGURES.every((f) => r[f] % ONE === ZERO));
  const put = (p: FileProblem & { by: Units }, numbers: number) => {
    if (abs(p.by) <= EXACT) return;
    const isSmall = isWhole && abs(p.by) * 2n <= BigInt(numbers) * ONE;
    (isSmall ? rounding : problems).push(p);
  };

  let shifted = 0;
  for (const r of rows) {
    const by = openOf(r) + r.periodDr - r.periodCr - closeOf(r);
    if (abs(by) > EXACT && !(isWhole && abs(by) <= 2n * ONE)) shifted++;
    put({ kind: 'row', row: r.row, code: r.code, by }, 4);
  }

  const above = new Map(
    rows.map((r) => [r.code, rowAbove(r.code, hierarchy, codes, existing)])
  );
  for (const r of rows) {
    const kids = rows.filter((x) => above.get(x.code) === r.code);
    if (!kids.length) continue;
    const sums = {
      open: (x: Figures) => openOf(x),
      periodDr: (x: Figures) => x.periodDr,
      periodCr: (x: Figures) => x.periodCr,
      close: (x: Figures) => closeOf(x),
    };
    const parts = new Set<Part>();
    for (const [name, of] of Object.entries(sums)) {
      const part = partOf[name];
      const by = of(r) - kids.reduce((n, x) => n + of(x), ZERO);
      if (abs(by) <= EXACT || parts.has(part)) continue;
      parts.add(part);
      put({ kind: 'parent', code: r.code, part, by }, kids.length + 1);
    }
  }

  // Memorandum accounts (001 …) have one side only.
  const top = rows.filter((r) => !above.get(r.code) && !isMemo(r.code));
  const totals = Object.fromEntries(
    FIGURES.map((f) => [f, top.reduce((n, r) => n + r[f], ZERO)])
  ) as Figures;
  put({ kind: 'sides', part: 'opening', by: openOf(totals) }, top.length);
  put(
    { kind: 'sides', part: 'period', by: totals.periodDr - totals.periodCr },
    top.length * 2
  );
  put({ kind: 'sides', part: 'closing', by: closeOf(totals) }, top.length);

  const first = Math.min(
    ...[...rows, ...parsed.badRows].map((r) => r.row),
    Infinity
  );
  const used = new Set([...rows, ...parsed.badRows].map((r) => r.row));
  const heading: string[] = [];
  grid.forEach((cells, i) => {
    const row = csvLineIndex(cells, i) + 1;
    if (used.has(row)) return;
    const text = cells
      .map((c) => c.trim())
      .filter(Boolean)
      .join(' ');
    if (!text) return;
    if (row < first) heading.push(text);
    const amounts = cells
      .slice(2, 2 + FIGURES.length)
      .map((c) => (c.trim() ? parseUnits(c) : null));
    const given = amounts.filter((u): u is Units => u !== null);
    if (!given.some((u) => u !== ZERO) || isColumnNumbers(given)) return;
    const isTotal = FIGURES.every(
      (f, j) =>
        abs((amounts[j] ?? ZERO) - totals[f]) <=
        (isWhole ? (BigInt(top.length) * ONE) / 2n : EXACT)
    );
    if (!isTotal) problems.push({ kind: 'left out', row, text });
  });

  const words = heading.join('\n');
  const dates = (
    words.match(/\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{4})\b/g) ?? []
  ).flatMap((d) => parseSourceDate(d) ?? []);
  return {
    rows,
    hierarchy,
    isOtherLayout: rows.length > 0 && shifted * 2 > rows.length,
    problems,
    rounding,
    totals,
    heading,
    dates,
    unit: UNIT.exec(words)?.[0] ?? null,
  };
}
