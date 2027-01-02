/**
 * Issue 471, files: "500.000" in a file is half a million or 500, and the file
 * doesn't say which. It is asked about only where the file itself can't show
 * it: one import with the right figures isn't stopped for nothing.
 *
 * What shows it, among the cells of the same kind (amounts apart from
 * quantities, as a person may write them in two ways):
 * - "1.500.000" or "1.234,50": the dot sets thousands apart;
 * - "31417.000" or "0.500": it is the decimal one, in files with three
 *   decimals in every cell, so not beside "12.5" in the same column;
 * - "12.5": it is the decimal one in files without needless zeros, as a
 *   spreadsheet's. Such a file has 12.345, but never 500.000.
 */
import type { Fyo } from 'fyo';
import { getCurrencyMinorUnit } from 'utils/currency';
import { groupsOfThree, withoutGroups } from 'utils/groupsOfThree';
import { Units, ZERO, formatUnits, parseUnits } from '../decimal';
import type { FieldIssue } from '../errors';
import { companyCurrency } from '../helpers';

export type DecimalSign = '.' | ',';

export interface FileCell {
  /** The line in the file (1 is the first). */
  line: number;
  column: string;
  text: string;
  /**
   * `rate`: an exchange rate, the books' currency for one of another. `dong`:
   * one in đồng or another currency of little worth. 25.432 is 25432 there.
   */
  of: 'money' | 'number' | 'rate' | 'dong';
}

/** What a reader calls for each cell that it reads as an amount. */
export type SeeCell = (cell: FileCell) => void;

/** Without its sign, its currency and brackets: "-500.000 VND" is "500.000". */
const bare = (text: string) =>
  text
    .trim()
    .replace(/^[\p{L}\p{Sc}\s(+\-\u2012-\u2014\u2212\uFF0D]+/u, '')
    .replace(/[\p{L}\p{Sc}\s)\-\u2012-\u2014\u2212\uFF0D]+$/u, '');

interface Shape {
  /** Can be read in two ways, by this mark. */
  two?: { mark: DecimalSign; whole: string; decimal: string };
  /** This mark surely sets thousands apart. */
  groups?: DecimalSign;
  /** This mark is surely the decimal one, before so many digits. */
  decimal?: { mark: DecimalSign; places: number; isPadded: boolean };
  /** 1500000, or 1 500 000: thousands, but no dot or comma between them. */
  isPlain?: boolean;
}

function shapeOf(text: string): Shape {
  const v = bare(text);
  const read = groupsOfThree(v);
  const marks = v.replace(/[^.,]/g, '');
  if (read?.decimal != null)
    return {
      two: {
        mark: marks as DecimalSign,
        whole: read.whole,
        decimal: read.decimal,
      },
    };
  if (read && marks) return { groups: marks[0] as DecimalSign };
  const both = /^\d{1,3}(?:([.,])\d{3})+([.,])(\d+)$/.exec(v);
  if (both && both[1] !== both[2])
    return {
      groups: both[1] as DecimalSign,
      decimal: {
        mark: both[2] as DecimalSign,
        places: both[3].length,
        isPadded: both[3].endsWith('0'),
      },
    };
  const one = /^[\d\s']*\d([.,])(\d+)$/.exec(v);
  if (one)
    return {
      decimal: {
        mark: one[1] as DecimalSign,
        places: one[2].length,
        isPadded: one[2].endsWith('0'),
      },
    };
  return /^\d{4,}$|^\d{1,3}([\s'])\d{3}(\1\d{3})*$/.test(v)
    ? { isPlain: true }
    : {};
}

/** Hardly any rate is that high, in đồng too: 165.432 there is a yen. */
const HIGHEST_RATE = 100000;

/** An exchange rate that hardly ever has thousands. */
const isDecimalRate = (of: FileCell['of'], whole: string) =>
  of === 'rate' || (of === 'dong' && Number(whole) >= HIGHEST_RATE);

export interface TwoWays extends FileCell {
  whole: string;
  decimal: string;
  /** The file leaves it open. Else it is read as its mark is by default. */
  isOpen: boolean;
}

/**
 * The cells that can be read in two ways. `used` are those that the import
 * takes: the others still show how the file writes. `decimals` is the
 * currency's.
 */
export function readInTwoWays(
  cells: FileCell[],
  decimals: number,
  used: (cell: FileCell) => boolean = () => true
): TwoWays[] {
  const out: TwoWays[] = [];
  for (const kind of ['money', 'number', 'rate', 'dong'] as const) {
    const all = cells
      .filter((c) => c.of === kind)
      .map((cell) => ({ cell, shape: shapeOf(cell.text) }));
    const has = (f: (x: Shape) => unknown) => all.some((x) => f(x.shape));
    const openIn = (two: NonNullable<Shape['two']>, column: string) => {
      const { mark, decimal } = two;
      const other = mark === '.' ? ',' : '.';
      if (mark === ',' && isDecimalRate(kind, two.whole))
        // 1,085 is hardly ever 1085 there, also beside a sheet's 1.0855.
        return !has((x) => x.groups === ',');
      if (has((x) => x.groups === mark || x.decimal?.mark === other))
        // A comma then sets thousands apart, as every reader takes it.
        return mark === '.';
      if (mark === ',')
        // An amount with a comma is taken as thousands, but not where three
        // decimals are usual: dinars, as 12,500 in Tunisia.
        return (
          (kind === 'number' || (kind === 'money' && decimals > 2)) &&
          !has((x) => x.groups === ',')
        );
      if (kind === 'dong') return true;
      // Where it is how such a number is written: dinars, and 1.085.
      if (kind === 'money' && decimals > 2) return false;
      if (kind === 'rate') return false;
      const places = (x: Shape) =>
        x.decimal?.mark === '.' ? x.decimal.places : undefined;
      const isUneven = all.some(
        ({ cell, shape }) =>
          cell.column === column && (places(shape) ?? 3) !== 3
      );
      // A sheet's number cell never ends in 0, so 1234.567 says nothing about
      // a typed 500.000; 1234.560 does.
      const endsIn0 = decimal.split('.')[1]?.length !== 3;
      if (!isUneven && has((x) => places(x) === 3 && x.decimal?.isPadded))
        return false;
      if (endsIn0) return true;
      // Written out in full elsewhere: no dots between thousands. In đồng,
      // where 12.345 is hardly ever twelve, that isn't enough.
      return !(
        has((x) => x.decimal?.mark === '.') ||
        (kind === 'number' || decimals > 0 ? has((x) => x.isPlain) : false)
      );
    };
    // It goes through all cells, so once for each answer that can differ.
    const known = new Map<string, boolean>();
    const isOpen = (two: NonNullable<Shape['two']>, column: string) => {
      const key = [
        two.mark,
        two.decimal.split('.')[1]?.length === 3,
        isDecimalRate(kind, two.whole),
        column,
      ].join('|');
      const before = known.get(key);
      if (before !== undefined) return before;
      const answer = openIn(two, column);
      known.set(key, answer);
      return answer;
    };
    for (const { cell, shape } of all)
      if (shape.two && used(cell)) {
        // Also as USD -500.000, or 500.000- from a bank.
        const sign = /[(\-\u2012-\u2014\u2212\uFF0D]/.test(cell.text)
          ? '-'
          : '';
        out.push({
          ...cell,
          whole: sign + shape.two.whole,
          decimal: sign + shape.two.decimal,
          isOpen: isOpen(shape.two, cell.column),
        });
      }
  }
  return out.sort((a, b) => a.line - b.line);
}

/** Those that are asked about. */
export const twoWayCells = (...args: Parameters<typeof readInTwoWays>) =>
  readInTwoWays(...args).filter((c) => c.isOpen);

const MOST = 5;
const listed = (cells: TwoWays[], say: (c: TwoWays) => string) =>
  cells
    .slice(0, MOST)
    .map(
      (c) =>
        `line ${c.line}, ${c.column}: ${JSON.stringify(c.text.trim())} ${say(
          c
        )}`
    )
    .join('; ') +
  (cells.length > MOST ? `; and ${cells.length - MOST} more like these` : '');

/**
 * What isn't asked about has its dot for decimals and its comma for
 * thousands. The answer "," turns both round, without a refusal.
 */
function alsoChanged(cells: TwoWays[]): string {
  const others = cells.filter((c) => !c.isOpen);
  if (!others.length) return '';
  const list = listed(others, (c) => {
    const [after, now] = c.text.includes('.')
      ? [c.whole, c.decimal]
      : [c.decimal, c.whole];
    return `would be ${after}, not ${now}`;
  });
  return ` With "," these would change too, though they aren't in doubt by themselves: ${list}.`;
}

/** The refusal, before anything is recorded or kept. */
export function twoWayIssues(
  cells: TwoWays[],
  answer = 'decimalSeparator'
): FieldIssue[] {
  const open = cells.filter((c) => c.isOpen);
  if (!open.length) return [];
  const shown = listed(open, (c) => `is ${c.whole} or ${c.decimal}`);
  const [grouped, point] = open[0].text.includes('.') ? [',', '.'] : ['.', ','];
  const { text, whole, decimal } = open[0];
  const cell = JSON.stringify(text.trim());
  return [
    {
      field: answer,
      message: `The file has numbers that can be read in two ways, and they aren't guessed: ${shown}.${alsoChanged(
        cells
      )} Nothing was imported or recorded. Find out first which it is: from the program that made the file, or show the Human one of these lines with both values and ask. In a sheet converted with \`yarn xlsx:csv\`, number cells have "." for decimals and never end in 0 after it: 500.000 or 12.500 there was typed as text and is often meant as thousands, so ask. Don't choose one only to get on: the amounts would be a thousand times too small or too large. Then send the same call again with ${answer} "${grouped}" if ${cell} means ${whole} there, or "${point}" if it means ${decimal}. The answer holds for every number in the file, quantities and rates too: if some are written the other way, have those cells corrected first.${
        cells.some((c) => c.of === 'rate' || c.of === 'dong')
          ? ' An exchange rate that it would make a thousand times too large or too small for these books is refused then.'
          : ''
      } Send it with dryRun: true and a key of its own first, and show the Human amountsRead`,
    },
  ];
}

/**
 * The sign is stated or saved for the amounts, and a rate may be written the
 * other way. With "," a rate of 1.085 would be 1085, with "." one of 1,085 too,
 * and in đồng 25.432 with "." would be 25.432: hardly ever right.
 */
export function rateIssues(cells: FileCell[], sign: DecimalSign): FieldIssue[] {
  const rates = cells
    .filter((c) => c.of === 'dong' || c.of === 'rate')
    .map((cell) => ({ cell, shape: shapeOf(cell.text) }));
  const grouped = new Set(rates.map((x) => x.shape.groups));
  const wrong = rates.flatMap(({ cell, shape: { two } }) => {
    if (!two) return [];
    const isWhole = two.mark !== sign;
    const isRare = isDecimalRate(cell.of, two.whole)
      ? isWhole && !grouped.has(two.mark)
      : !isWhole;
    return isRare ? [{ cell, two, isWhole }] : [];
  });
  const issues = wrong.slice(0, MOST).map(({ cell, two, isWhole }) => {
    const text = JSON.stringify(cell.text.trim());
    const mark = two.mark === '.' ? 'dot' : 'comma';
    // As it is, 25.432 would be refused again.
    const small = isWhole
      ? two.decimal.replace('.', sign)
      : withoutGroups(two.decimal).replace('.', sign);
    return {
      field: 'content',
      message: `line ${cell.line}, ${
        cell.column
      }: with "${sign}" as the decimal sign the exchange rate ${text} is ${
        isWhole ? two.whole : two.decimal
      }, which is hardly ever right in these books. Nothing was imported or recorded. If it is ${
        two.decimal
      }, have it written as ${small} in the file; if it is ${
        two.whole
      }, without the ${mark}`,
    };
  });
  if (wrong.length > MOST)
    issues.push({
      field: 'content',
      message: `and ${wrong.length - MOST} more like these`,
    });
  return issues;
}

export const companyMinor = (fyo: Fyo): number =>
  getCurrencyMinorUnit(companyCurrency(fyo))?.decimals ?? 2;

/** One column of amounts, as it was read. */
export interface AmountsRead {
  column: string;
  cells: number;
  sum: string;
  smallest: string;
  largest: string;
  /** As the file writes them, those with a dot, comma or space first. */
  examples: { line: number; written: string; read: string }[];
}

/** For the preview and the result: what the import made of the amounts. */
export function amountsRead(
  cells: FileCell[],
  read: (text: string) => string | null
): AmountsRead[] {
  const columns = new Map<string, { cell: FileCell; value: Units }[]>();
  for (const cell of cells) {
    const value = parseUnits(read(cell.text) ?? '');
    if (value === null) continue;
    const list = columns.get(cell.column) ?? [];
    list.push({ cell, value });
    columns.set(cell.column, list);
  }
  return [...columns].map(([column, list]) => {
    const values = list.map((x) => x.value);
    const marked = list.filter((x) => /\d[.,\s']\d/.test(x.cell.text));
    return {
      column,
      cells: list.length,
      sum: formatUnits(
        values.reduce((a, b) => a + b, ZERO),
        0
      ),
      smallest: formatUnits(
        values.reduce((a, b) => (b < a ? b : a)),
        0
      ),
      largest: formatUnits(
        values.reduce((a, b) => (b > a ? b : a)),
        0
      ),
      examples: (marked.length ? marked : list)
        .slice(0, 3)
        .map(({ cell, value }) => ({
          line: cell.line,
          written: cell.text.trim(),
          read: formatUnits(value, 0),
        })),
    };
  });
}
