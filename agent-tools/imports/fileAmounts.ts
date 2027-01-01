/**
 * Issue 471, files: "500.000" in a file is half a million or 500, and the file
 * doesn't say which. It is asked about only where the file itself can't show
 * it: one import with the right figures isn't stopped for nothing.
 *
 * What shows it, among the cells of the same kind (amounts apart from
 * quantities, as a person may write them in two ways):
 * - "1.500.000" or "1.234,50": the dot sets thousands apart;
 * - "31417.000" or "0.500": it is the decimal one, in files with three
 *   decimals in every cell;
 * - "12.5": it is the decimal one in files without needless zeros, as a
 *   spreadsheet's. Such a file has 12.345, but never 500.000.
 */
import type { Fyo } from 'fyo';
import { getCurrencyMinorUnit } from 'utils/currency';
import { groupsOfThree } from 'utils/groupsOfThree';
import { Units, ZERO, formatUnits, parseUnits } from '../decimal';
import type { FieldIssue } from '../errors';
import { companyCurrency } from '../helpers';

export type DecimalSign = '.' | ',';

export interface FileCell {
  /** The line in the file (1 is the first). */
  line: number;
  column: string;
  text: string;
  /** `rate`: an exchange rate, the books' currency for one of another. */
  of: 'money' | 'number' | 'rate';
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
  decimal?: { mark: DecimalSign; places: number };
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
      decimal: { mark: both[2] as DecimalSign, places: both[3].length },
    };
  const one = /^[\d\s']*\d([.,])(\d+)$/.exec(v);
  if (one)
    return { decimal: { mark: one[1] as DecimalSign, places: one[2].length } };
  return /^\d{4,}$|^\d{1,3}([\s'])\d{3}(\1\d{3})*$/.test(v)
    ? { isPlain: true }
    : {};
}

export interface TwoWays extends FileCell {
  whole: string;
  decimal: string;
}

/**
 * The cells that the file leaves open. `used` are those that the import takes:
 * the others still show how the file writes. `decimals` is the currency's.
 */
export function twoWayCells(
  cells: FileCell[],
  decimals: number,
  used: (cell: FileCell) => boolean = () => true
): TwoWays[] {
  const out: TwoWays[] = [];
  for (const of of ['money', 'number', 'rate'] as const) {
    const all = cells
      .filter((c) => c.of === of)
      .map((cell) => ({ cell, shape: shapeOf(cell.text) }));
    const has = (f: (x: Shape) => unknown) => all.some((x) => f(x.shape));
    const isOpen = (two: NonNullable<Shape['two']>) => {
      const { mark, decimal } = two;
      const other = mark === '.' ? ',' : '.';
      if (has((x) => x.groups === mark || x.decimal?.mark === other))
        // A comma then sets thousands apart, as every reader takes it.
        return mark === '.';
      if (mark === ',')
        // An amount with a comma is taken as thousands, as before.
        return of === 'number' && !has((x) => x.groups === ',');
      // Where it is how such a number is written: dinars, and 1.085.
      if (of === 'money' && decimals > 2) return false;
      if (of === 'rate' && decimals > 0) return false;
      if (has((x) => x.decimal?.mark === '.' && x.decimal.places === 3))
        return false;
      if (decimal.split('.')[1]?.length !== 3) return true;
      // Written out in full elsewhere: no dots between thousands. In đồng,
      // where 12.345 is hardly ever twelve, that isn't enough.
      return !(
        has((x) => x.decimal?.mark === '.') ||
        (of === 'number' || decimals > 0 ? has((x) => x.isPlain) : false)
      );
    };
    for (const { cell, shape } of all)
      if (shape.two && used(cell) && isOpen(shape.two)) {
        const sign = /^\s*[(\-\u2012-\u2014\u2212\uFF0D]/.test(cell.text)
          ? '-'
          : '';
        out.push({
          ...cell,
          whole: sign + shape.two.whole,
          decimal: sign + shape.two.decimal,
        });
      }
  }
  return out.sort((a, b) => a.line - b.line);
}

const MOST = 5;

/** The refusal, before anything is recorded or kept. */
export function twoWayIssues(
  open: TwoWays[],
  answer = 'decimalSeparator'
): FieldIssue[] {
  if (!open.length) return [];
  const shown = open
    .slice(0, MOST)
    .map(
      (c) =>
        `line ${c.line}, ${c.column}: ${JSON.stringify(c.text.trim())} is ${
          c.whole
        } or ${c.decimal}`
    )
    .join('; ');
  const more =
    open.length > MOST ? `; and ${open.length - MOST} more like these` : '';
  const [grouped, point] = open[0].text.includes('.') ? [',', '.'] : ['.', ','];
  const { text, whole, decimal } = open[0];
  const cell = JSON.stringify(text.trim());
  return [
    {
      field: answer,
      message: `The file has numbers that can be read in two ways, and they aren't guessed: ${shown}${more}. Nothing was imported or recorded. Send the same call again with ${answer} "${grouped}" if ${cell} means ${whole} there, or "${point}" if it means ${decimal}. Go by who made the file: a spreadsheet converted with \`yarn xlsx:csv\` has "." for decimals; in a file from a Vietnamese or European program, or typed by hand, 500.000 is often half a million. If you can't tell, show the Human one of these lines and ask. Don't choose one only to get on: the amounts would be a thousand times too small or too large`,
    },
  ];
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
