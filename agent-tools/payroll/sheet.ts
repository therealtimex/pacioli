/**
 * Payroll import (#39): the sheet and the entry it makes. Pure: no fyo.
 *
 * A payroll sheet is CSV text with a header row: `code` (an anonymous
 * employee code, as for #40), optionally `expenseAccount` (an account code
 * for that employee's cost), and one column per amount: gross pay, each
 * deduction withheld, each employer contribution, net pay. The company's
 * mapping (PayrollMapping) says what each column is and which account it
 * goes to.
 *
 * No personal data enters the books. The sheet is checked when the request
 * is read, before the tool-call log records it (agent-tools/invoke.ts parses
 * the input first): a code must be anonymous, every other cell an amount
 * (plain digits, no leading zero, which an account number or an ID would
 * have), and a column whose name says name, bank, ID, phone, email or
 * address is refused. Then the mapping must know every column.
 */
import { createHash } from 'crypto';
import { formatUnits, parseUnits, SCALE, Units, ZERO } from '../decimal';
import { FieldIssue } from '../errors';
import { ACCOUNT_CODE } from '../imports/accounts';
import { Spec, TypedAmount } from '../spec';
import { EMPLOYEE_CODE_HINT, EMPLOYEE_CODE_PATTERN } from './vnPayroll';
import { parseCsv } from 'models/bank/csv';

export const CODE_COLUMN = 'code';
export const EXPENSE_COLUMN = 'expenseAccount';
/**
 * basis (#103 F): a wage base the provider reports (e.g. Social Security
 * wages), read and totalled for the run's checks; never posted, and outside
 * gross − deductions = net.
 */
export const COLUMN_KINDS = [
  'gross',
  'deduction',
  'employer',
  'net',
  'basis',
] as const;
export type ColumnKind = typeof COLUMN_KINDS[number];

/** A column name: an identifier, as calculate_vn_payroll's columns are. */
export const COLUMN_NAME = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
export const COLUMN_NAME_HINT =
  'must be a column name of letters, digits and "_", starting with a letter, at most 40 characters (e.g. "grossPay", "employeeBhxh")';
/** Column names that say they hold a person's data. */
const PERSONAL_COLUMN =
  /name|^ten$|hoten|bank|^stk|iban|swift|routing|acct|accountno|accountnumber|cmnd|cccd|passport|identity|nationalid|ssn|taxcode|taxid|^mst$|^tin$|phone|mobile|email|address|birth|^dob$/i;
/** A non-negative amount: plain digits, no grouping, no leading zero. */
const AMOUNT = /^(0|[1-9]\d*)(\.\d+)?$/;

export const MAX_SHEET_ROWS = 2000;
export const MAX_SHEET_CHARS = 900_000;
const MAX_LISTED = 20;

export function personalColumn(name: string): boolean {
  return PERSONAL_COLUMN.test(name);
}

/**
 * #103 F (core r97 contract; agent-dev's r97 answer 1): a code shaped like
 * a US Social Security or individual taxpayer number (123-45-6789,
 * 123 45 6789, 123456789) or an employer identification number
 * (12-3456789). EMPLOYEE_CODE_PATTERN refused only a run of 9 digits, so
 * the dashed forms passed it (since agent r186 it refuses them too); this
 * check stays first, for the words naming the US numbers.
 */
const US_TAX_NUMBER = /^(\d{3}[- ]?\d{2}[- ]?\d{4}|\d{2}-?\d{7})$/;
export function usTaxNumberShape(code: string): boolean {
  return US_TAX_NUMBER.test(code);
}

export interface SheetRow {
  /** The line in the file, 1 for the header. */
  line: number;
  code: string;
  expenseAccount: string | null;
  /** Each amount column's value as written ("" read as 0). */
  amounts: Record<string, Units>;
}

export interface PayrollSheet {
  /** The amount columns, in the file's order. */
  columns: string[];
  hasExpenseColumn: boolean;
  rows: SheetRow[];
}

function delimiterOf(header: string): string {
  if (header.includes(',')) return ',';
  if (header.includes('\t')) return '\t';
  if (header.includes(';')) return ';';
  return ',';
}

function listed(lines: string[]): string {
  return lines.length > MAX_LISTED
    ? `${lines.slice(0, MAX_LISTED).join('; ')}; and ${
        lines.length - MAX_LISTED
      } more`
    : lines.join('; ');
}

/**
 * The sheet, or what is wrong with it. Messages name lines and columns but
 * never repeat a refused cell, so a refusal does not carry what it refuses.
 */
export function parsePayrollSheet(
  content: string,
  field = 'content'
): { ok: true; sheet: PayrollSheet } | { ok: false; issues: FieldIssue[] } {
  const fail = (message: string) => ({
    ok: false as const,
    issues: [{ field, message }],
  });
  const text = content.replace(/^﻿/, '');
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const grid = parseCsv(text, delimiterOf(firstLine))
    .map((cells, i) => ({ cells: cells.map((c) => c.trim()), line: i + 1 }))
    .filter((r) => r.cells.some((c) => c !== ''));
  if (grid.length < 2)
    return fail('needs a header row and at least one employee row');
  const header = grid[0].cells;

  const headerProblems: string[] = [];
  const seen = new Set<string>();
  for (const [i, name] of header.entries()) {
    const where = `header column ${i + 1}`;
    if (!COLUMN_NAME.test(name))
      headerProblems.push(`${where} ${COLUMN_NAME_HINT}`);
    else if (seen.has(name.toLowerCase()))
      headerProblems.push(`${where} "${name}" appears twice`);
    else if (name !== EXPENSE_COLUMN && personalColumn(name))
      headerProblems.push(
        `${where} "${name}" looks like personal data (a name, ID, bank detail or contact); remove it: the books never hold it`
      );
    seen.add(name.toLowerCase());
  }
  if (!header.includes(CODE_COLUMN))
    headerProblems.push(`the header has no "${CODE_COLUMN}" column`);
  if (headerProblems.length) return fail(listed(headerProblems));

  const columns = header.filter(
    (h) => h !== CODE_COLUMN && h !== EXPENSE_COLUMN
  );
  if (!columns.length) return fail('the header has no amount columns');
  if (grid.length - 1 > MAX_SHEET_ROWS)
    return fail(
      `has ${grid.length - 1} employee rows; at most ${MAX_SHEET_ROWS}`
    );

  const problems: string[] = [];
  const rows: SheetRow[] = [];
  const codes = new Map<string, number>();
  for (const { cells, line } of grid.slice(1)) {
    if (cells.length !== header.length) {
      problems.push(
        `line ${line} has ${cells.length} cells, the header ${header.length}`
      );
      continue;
    }
    const row: SheetRow = {
      line,
      code: '',
      expenseAccount: null,
      amounts: {},
    };
    for (const [i, name] of header.entries()) {
      const cell = cells[i];
      if (name === CODE_COLUMN) {
        if (usTaxNumberShape(cell))
          problems.push(
            `line ${line}, ${CODE_COLUMN}: is shaped like a US Social Security, taxpayer or employer identification number (nine digits, grouped 3-2-4 or 2-7); use an anonymous payroll code such as "E001": the books never hold it`
          );
        else if (!EMPLOYEE_CODE_PATTERN.test(cell))
          problems.push(`line ${line}, ${CODE_COLUMN}: ${EMPLOYEE_CODE_HINT}`);
        else if (codes.has(cell))
          problems.push(
            `line ${line}, ${CODE_COLUMN}: "${cell}" is also on line ${String(
              codes.get(cell)
            )}`
          );
        else codes.set(cell, line);
        row.code = cell;
      } else if (name === EXPENSE_COLUMN) {
        if (cell && !ACCOUNT_CODE.test(cell))
          problems.push(
            `line ${line}, ${EXPENSE_COLUMN}: must be an account code such as "6421", or empty for the mapping's`
          );
        row.expenseAccount = cell || null;
      } else if (cell === '') {
        row.amounts[name] = ZERO;
      } else if (!AMOUNT.test(cell)) {
        problems.push(
          `line ${line}, ${name}: must be an amount of plain digits with "." for decimals, not negative, no thousands separators and no leading zero`
        );
      } else {
        row.amounts[name] = parseUnits(cell) as Units;
      }
    }
    rows.push(row);
  }
  if (problems.length) return fail(listed(problems));
  return {
    ok: true,
    sheet: { columns, hasExpenseColumn: header.includes(EXPENSE_COLUMN), rows },
  };
}

/** The `content` field: checked as the request is read (see above). */
export class PayrollSheetSpec implements Spec<string> {
  readonly optional = false;
  constructor(private description: string) {}
  parse(value: unknown, path: string, issues: FieldIssue[]) {
    if (typeof value !== 'string') {
      issues.push({ field: path, message: 'must be a string (CSV text)' });
      return;
    }
    if (value.length > MAX_SHEET_CHARS) {
      issues.push({
        field: path,
        message: `must be at most ${MAX_SHEET_CHARS} characters`,
      });
      return;
    }
    const parsed = parsePayrollSheet(value, path);
    if (!parsed.ok) {
      issues.push(...parsed.issues);
      return;
    }
    return value;
  }
  schema() {
    return {
      type: 'string',
      maxLength: MAX_SHEET_CHARS,
      description: this.description,
    };
  }
  /** Issue 471: by line and column, as the cell itself is never repeated. */
  amounts(value: unknown, path: string, out: TypedAmount[]) {
    if (typeof value !== 'string' || value.length > MAX_SHEET_CHARS) return;
    const text = value.replace(/^\uFEFF/, '');
    const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
    const [header = [], ...rows] = parseCsv(text, delimiterOf(firstLine));
    for (const [i, cells] of rows.entries())
      for (const [k, cell] of cells.entries()) {
        const name = (header[k] ?? '').trim();
        if (name === CODE_COLUMN || name === EXPENSE_COLUMN) continue;
        out.push({
          path,
          text: cell,
          of: 'money',
          isPrivate: `line ${i + 2}, ${name}`,
        });
      }
  }
}

/* ------------------------------------------------------------------ */
/* The entry                                                           */
/* ------------------------------------------------------------------ */

export interface MappingColumn {
  column: string;
  kind: ColumnKind;
  /** gross: the expense account (else the row's, else the mapping's);
   *  deduction and employer: the liability credited. */
  account: string | null;
  /** employer: the expense account debited (else the row's, else the
   *  mapping's). */
  expenseAccount: string | null;
}

export interface Mapping {
  name: string;
  payableAccount: string;
  expenseAccount: string;
  bankAccount: string | null;
  /** The preset the mapping was set from (vn-tt133, us-payroll), or null
   *  for one given by columns. A us-payroll run's accrual is dated on its
   *  pay date (#103 F). */
  preset: string | null;
  columns: MappingColumn[];
  /**
   * #103 (plan §1d, core r104): the company keeps each anonymous code's
   * W-2 totals on its runs (us-payroll only). Off by default.
   */
  keepEmployeeTotals: boolean;
}

export interface EntryLine {
  account: string;
  /** Positive debit, negative credit. */
  amount: Units;
}

export interface PayrollEntry {
  employees: number;
  columns: (MappingColumn & { total: Units })[];
  totals: { gross: Units; deductions: Units; employer: Units; net: Units };
  /** The payroll entry, per account, never per employee. Basis columns
   *  are totalled in `columns` and never posted. */
  lines: EntryLine[];
}

/**
 * The entry for a sheet under a mapping, or the problems: columns the
 * mapping does not know or the sheet lacks, amounts finer than the
 * currency's minor unit, and rows where gross − deductions ≠ net (named).
 * `rowExpense` gives a row's own expense account (resolved by the caller).
 */
export function payrollEntry(
  sheet: PayrollSheet,
  mapping: Mapping,
  decimals: number,
  rowExpense: (row: SheetRow) => string | null,
  field = 'content'
): { ok: true; entry: PayrollEntry } | { ok: false; issues: FieldIssue[] } {
  const issues: FieldIssue[] = [];
  const byName = new Map(mapping.columns.map((c) => [c.column, c]));
  const unknown = sheet.columns.filter((c) => !byName.has(c));
  if (unknown.length)
    issues.push({
      field,
      message: `columns not in mapping "${mapping.name}": ${unknown.join(
        ', '
      )}. Remove them, or add them with set_payroll_mapping`,
    });
  const missing = mapping.columns
    .map((c) => c.column)
    .filter((c) => !sheet.columns.includes(c));
  if (missing.length)
    issues.push({
      field,
      message: `mapping "${mapping.name}" needs the columns ${missing.join(
        ', '
      )}; give each (0 or empty where none)`,
    });
  if (issues.length) return { ok: false, issues };

  const unit = 10n ** BigInt(SCALE - decimals);
  const fine: string[] = [];
  const unbalanced: string[] = [];
  const of = (kind: ColumnKind) =>
    mapping.columns.filter((c) => c.kind === kind);
  const sum = (row: SheetRow, cols: MappingColumn[]) =>
    cols.reduce((t, c) => t + row.amounts[c.column], ZERO);
  for (const row of sheet.rows) {
    for (const c of mapping.columns) {
      if (row.amounts[c.column] % unit !== ZERO)
        fine.push(`line ${row.line} (${row.code}), ${c.column}`);
    }
    const gross = sum(row, of('gross'));
    const deductions = sum(row, of('deduction'));
    const net = sum(row, of('net'));
    if (gross - deductions !== net)
      unbalanced.push(
        `line ${row.line} (${row.code}): gross ${formatUnits(
          gross,
          0
        )} − deductions ${formatUnits(deductions, 0)} = ${formatUnits(
          gross - deductions,
          0
        )}, but net pay is ${formatUnits(net, 0)}`
      );
  }
  if (fine.length)
    issues.push({
      field,
      message: `amounts finer than the currency's ${decimals} decimal place(s): ${listed(
        fine
      )}`,
    });
  if (unbalanced.length)
    issues.push({
      field,
      message: `rows that do not add up (gross − deductions ≠ net): ${listed(
        unbalanced
      )}`,
    });
  if (issues.length) return { ok: false, issues };

  const totals = { gross: ZERO, deductions: ZERO, employer: ZERO, net: ZERO };
  const columnTotals = new Map<string, Units>();
  const grossBy = new Map<string, Units>();
  const employerBy = new Map<string, Units>();
  const employerCredit = new Map<string, Units>();
  const deductionCredit = new Map<string, Units>();
  const add = (m: Map<string, Units>, k: string, v: Units) =>
    m.set(k, (m.get(k) ?? ZERO) + v);
  for (const row of sheet.rows) {
    const own = rowExpense(row);
    for (const c of mapping.columns) {
      const v = row.amounts[c.column];
      add(columnTotals, c.column, v);
      if (c.kind === 'gross') {
        totals.gross += v;
        add(grossBy, c.account ?? own ?? mapping.expenseAccount, v);
      } else if (c.kind === 'deduction') {
        totals.deductions += v;
        add(deductionCredit, c.account as string, v);
      } else if (c.kind === 'employer') {
        totals.employer += v;
        add(employerBy, c.expenseAccount ?? own ?? mapping.expenseAccount, v);
        add(employerCredit, c.account as string, v);
      } else if (c.kind === 'net') {
        totals.net += v;
      }
      // basis: totalled above (columnTotals), never posted.
    }
  }
  if (totals.gross === ZERO)
    return {
      ok: false,
      issues: [
        { field, message: 'the gross pay adds up to 0: nothing to draft' },
      ],
    };

  const lines: EntryLine[] = [];
  const push = (account: string, amount: Units) => {
    if (amount !== ZERO) lines.push({ account, amount });
  };
  // 1. Gross pay: Dr expense / Cr payable.
  for (const [account, v] of grossBy) push(account, v);
  push(mapping.payableAccount, -totals.gross);
  // 2. Employer contributions: Dr expense / Cr each liability.
  for (const [account, v] of employerBy) push(account, v);
  for (const [account, v] of employerCredit) push(account, -v);
  // 3. Deductions withheld: Dr payable / Cr each liability. The payable is
  //    left with the net pay.
  push(mapping.payableAccount, totals.deductions);
  for (const [account, v] of deductionCredit) push(account, -v);

  return {
    ok: true,
    entry: {
      employees: sheet.rows.length,
      columns: mapping.columns.map((c) => ({
        ...c,
        total: columnTotals.get(c.column) ?? ZERO,
      })),
      totals,
      lines,
    },
  };
}

/**
 * The run's identity: the mapping, the period and the rows (sorted by code,
 * amounts by value, so "100" and "100.00" are one run). The same sheet
 * imported again is found by it.
 */
export function sheetHash(
  sheet: PayrollSheet,
  mapping: string,
  period: string
): string {
  const columns = [...sheet.columns].sort();
  const rows = [...sheet.rows]
    .sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0))
    .map((r) => [
      r.code,
      r.expenseAccount ?? '',
      ...columns.map((c) => r.amounts[c].toString()),
    ]);
  return createHash('sha256')
    .update(JSON.stringify({ mapping, period, columns, rows }))
    .digest('hex');
}
