/**
 * The Vietnamese trial balance ("Bảng cân đối số phát sinh", CĐSPS) layout
 * (Spike 04 / WP2.2, WP2.3).
 *
 * Columns, in order: account code, account name, opening Dr, opening Cr,
 * period Dr, period Cr, closing Dr, closing Cr. Any further columns are
 * ignored. A data row is a row whose first cell is an account code; title,
 * header, totals and footer rows are skipped. The same order serves a raw
 * sheet converted with `yarn xlsx:csv` and an extract with a header line
 * (`code,name,open_dr,open_cr,period_dr,period_cr,close_dr,close_cr`).
 *
 * Parents. A CĐSPS lists each account and its parents with their totals.
 * Where a sub-account belongs is read from its code and checked against
 * those totals:
 * - `X-NN` belongs to `X`.
 * - Otherwise its parent is the longest code that prefixes it (in the file
 *   or the chart), unless the file's totals say otherwise: if a parent's
 *   figures are not the sum of its children's, a child that also fits a
 *   shorter prefix is moved there when that makes both add up. (Some
 *   charts add a digit to a level-2 code for a sibling, e.g. a "…80"
 *   account next to "…8".)
 * Totals are compared on net opening, period debit, period credit and net
 * closing, to a tolerance of 0.001.
 */
import { csvLineIndex } from 'models/bank/csvSource';
import { Units, ZERO, abs, formatUnits, parseUnits } from '../decimal';
import { isAccountCode } from './accounts';
import { readAmount } from './csvImport';
import type { DecimalSign, SeeCell } from './fileAmounts';

export interface TbRow {
  row: number;
  code: string;
  name: string;
  openDr: Units;
  openCr: Units;
  periodDr: Units;
  periodCr: Units;
  closeDr: Units;
  closeCr: Units;
}

export interface TbParseResult {
  rows: TbRow[];
  badRows: { row: number; code: string; message: string }[];
  duplicates: { code: string; rows: number[] }[];
}

const COLUMNS = [
  'openDr',
  'openCr',
  'periodDr',
  'periodCr',
  'closeDr',
  'closeCr',
] as const;

const AMOUNT_COLUMNS: Record<typeof COLUMNS[number], string> = {
  openDr: 'C (opening debit / Nợ đầu kỳ)',
  openCr: 'D (opening credit / Có đầu kỳ)',
  periodDr: 'E (period debit / Phát sinh Nợ)',
  periodCr: 'F (period credit / Phát sinh Có)',
  closeDr: 'G (closing debit / Nợ cuối kỳ)',
  closeCr: 'H (closing credit / Có cuối kỳ)',
};

export function parseTrialBalance(
  grid: string[][],
  /** Issue 471: the file's decimal sign, if stated; and its amounts. */
  sign?: DecimalSign,
  see?: SeeCell
): TbParseResult {
  const rows: TbRow[] = [];
  const badRows: TbParseResult['badRows'] = [];
  const seen = new Map<string, number[]>();
  grid.forEach((r, i) => {
    const code = (r[0] ?? '').trim();
    if (!isAccountCode(code)) return;
    const row = csvLineIndex(r, i) + 1;
    const values: Units[] = [];
    const bad: string[] = [];
    COLUMNS.forEach((c, j) => {
      const text = (r[2 + j] ?? '').trim();
      if (text) see?.({ line: row, column: c, text, of: 'money' });
      const v = text === '' ? ZERO : parseUnits(readAmount(text, sign) ?? '');
      if (v === null) bad.push(`${AMOUNT_COLUMNS[c]} "${text}"`);
      values.push(v ?? ZERO);
    });
    if (bad.length) {
      badRows.push({
        row,
        code,
        message: `not a number: ${bad.join(', ')}`,
      });
      return;
    }
    seen.set(code, [...(seen.get(code) ?? []), row]);
    rows.push({
      row,
      code,
      name: (r[1] ?? '').trim().replace(/\s+/g, ' '),
      openDr: values[0],
      openCr: values[1],
      periodDr: values[2],
      periodCr: values[3],
      closeDr: values[4],
      closeCr: values[5],
    });
  });
  const duplicates = [...seen.entries()]
    .filter(([, r]) => r.length > 1)
    .map(([code, r]) => ({ code, rows: r }));
  return { rows, badRows, duplicates };
}

export const isUsed = (r: TbRow) => COLUMNS.some((c) => r[c] !== ZERO);

/* ------------------------------------------------------------------ */
/* Parents                                                             */
/* ------------------------------------------------------------------ */

export interface Placement {
  code: string;
  parent: string | null;
  /** Other parents the code would fit, longest first (non-hyphen codes). */
  alternatives: string[];
}

export interface Hierarchy {
  parentOf: Map<string, string | null>;
  /** File codes with at least one child in the file. */
  parents: Set<string>;
  unplaced: { code: string; message: string }[];
  /** Parents whose figures still do not add up (reported, not fatal). */
  rollupProblems: {
    code: string;
    column: string;
    parent: string;
    children: string;
  }[];
  moved: { code: string; from: string; to: string }[];
}

const TOLERANCE = parseUnits('0.001')!;

type Figures = { open: Units; periodDr: Units; periodCr: Units; close: Units };
const figuresOf = (r: TbRow): Figures => ({
  open: r.openDr - r.openCr,
  periodDr: r.periodDr,
  periodCr: r.periodCr,
  close: r.closeDr - r.closeCr,
});

/** Proper prefixes of `code` that are known codes, longest first. */
function candidatesFor(code: string, known: Set<string>): string[] {
  const dash = code.lastIndexOf('-');
  if (dash > 0) {
    const base = code.slice(0, dash);
    return known.has(base) ? [base] : [];
  }
  const out: string[] = [];
  for (let len = code.length - 1; len >= 3; len--) {
    const p = code.slice(0, len);
    if (known.has(p)) out.push(p);
  }
  return out;
}

/**
 * Parent of every code in the file. `existing` holds the company's codes
 * and their parents' codes: an existing account keeps its parent.
 */
export function inferHierarchy(
  rows: TbRow[],
  existing: Map<string, string | null>
): Hierarchy {
  const byCode = new Map(rows.map((r) => [r.code, r]));
  const known = new Set<string>([...existing.keys(), ...byCode.keys()]);
  const parentOf = new Map<string, string | null>();
  const alternatives = new Map<string, string[]>();
  const unplaced: Hierarchy['unplaced'] = [];

  for (const r of rows) {
    if (existing.has(r.code)) {
      parentOf.set(r.code, existing.get(r.code) ?? null);
      continue;
    }
    const cands = candidatesFor(r.code, known);
    if (!cands.length) {
      unplaced.push({
        code: r.code,
        message: r.code.includes('-')
          ? `its base ${r.code.slice(
              0,
              r.code.lastIndexOf('-')
            )} is neither in the file nor in the chart`
          : 'no code in the file or the chart is a prefix of it',
      });
      continue;
    }
    parentOf.set(r.code, cands[0]);
    alternatives.set(r.code, cands.slice(1));
  }

  // A row's parent for the totals: its nearest ancestor that is in the file
  // (a chart account the file leaves out, e.g. 3331 between 333 and 33311,
  // is passed through).
  const fileParent = (code: string): string | null => {
    let p = parentOf.has(code)
      ? parentOf.get(code)!
      : existing.get(code) ?? null;
    let guard = 0;
    while (p && !byCode.has(p) && guard++ < 20) {
      p = parentOf.has(p) ? parentOf.get(p)! : existing.get(p) ?? null;
    }
    return p;
  };
  const childrenOf = (p: string) =>
    rows.filter((r) => fileParent(r.code) === p);
  const mismatch = (p: string): keyof Figures | null => {
    const parent = byCode.get(p);
    const kids = childrenOf(p);
    if (!parent || !kids.length) return null;
    const pf = figuresOf(parent);
    for (const k of ['open', 'periodDr', 'periodCr', 'close'] as const) {
      const sum = kids.reduce((s, c) => s + figuresOf(c)[k], ZERO);
      if (abs(sum - pf[k]) > TOLERANCE) return k;
    }
    return null;
  };

  // Repair: move a child up to a shorter prefix when that makes the
  // parent and the new parent both add up.
  const moved: Hierarchy['moved'] = [];
  let changed = true;
  let guard = 0;
  while (changed && guard++ < 100) {
    changed = false;
    for (const p of [
      ...new Set([...parentOf.values()].filter((v): v is string => !!v)),
    ]) {
      if (!mismatch(p)) continue;
      for (const child of childrenOf(p)) {
        const alts = alternatives.get(child.code) ?? [];
        for (const alt of alts) {
          const was = parentOf.get(child.code)!;
          const altWasOk = !mismatch(alt);
          parentOf.set(child.code, alt);
          // Accept when the parent now adds up and the new parent is no
          // worse off than before.
          if (!mismatch(p) && (!altWasOk || !mismatch(alt))) {
            alternatives.set(child.code, alts.slice(alts.indexOf(alt) + 1));
            moved.push({ code: child.code, from: was, to: alt });
            changed = true;
            break;
          }
          parentOf.set(child.code, was);
        }
        if (changed) break;
      }
      if (changed) break;
    }
  }

  const parents = new Set<string>();
  for (const r of rows) {
    const p = fileParent(r.code);
    if (p) parents.add(p);
  }

  const rollupProblems: Hierarchy['rollupProblems'] = [];
  for (const p of parents) {
    const k = mismatch(p);
    if (!k) continue;
    const parent = figuresOf(byCode.get(p)!);
    const sum = childrenOf(p).reduce((s, c) => s + figuresOf(c)[k], ZERO);
    rollupProblems.push({
      code: p,
      column: k,
      parent: formatUnits(parent[k]),
      children: formatUnits(sum),
    });
  }

  return { parentOf, parents, unplaced, rollupProblems, moved };
}
