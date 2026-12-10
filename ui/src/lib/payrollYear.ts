/**
 * ui r150 (issue 103, from core r104): the year on Payroll taxes: Form 940
 * (FUTA) and the W-3's totals, as the read-only views give them
 * (`GET /api/view/form-940?year`, `GET /api/view/w2-totals?year`). Every
 * figure is a preview for a US preparer: nothing here files or pays.
 * Nothing per person: the W-2 view has no employees, and none is asked for.
 */
import { csvCell } from './vatReturn';
import type { DueStatus, Tie } from './payrollTaxes';

export type Form940Status = DueStatus | 'carried';

export interface Form940Quarter {
  quarter: string;
  liability: string;
  carriedIn: string;
  amountDue: string;
  due: string | null;
  paid: string;
  paidOn: string | null;
  status: Form940Status;
  daysLate: number | null;
}

export interface Form940 {
  preview: true;
  words: string;
  year: number;
  from: string;
  to: string;
  /** False: no Form 940 here (the nonprofit chart, or no FUTA account). */
  applies: boolean;
  runs: string[];
  /** The states the year's runs name (line 1a, or 1b with Schedule A). */
  states: string[];
  /** Null when it doesn't apply; lines 4 and 5 are null (not in the books). */
  lines: Record<string, string | null> | null;
  scheduleA: {
    state: string;
    futaWages: string;
    reduction: string;
    amount: string;
  }[];
  unallocated: { run: string; futaWages: string; states: string[] }[];
  part5Required: boolean;
  quarters: Form940Quarter[];
  ties: Tie[];
  notes: string[];
}

export interface W2Totals {
  preview: true;
  words: string;
  year: number;
  from: string;
  to: string;
  runs: string[];
  w3: Record<'1' | '2' | '3' | '4' | '5' | '6' | '7', string> & {
    /** How many W-2s: null when no employee totals were kept. */
    c: number | null;
    states: { state: string; '16': string; '17': string }[];
    localities: { locality: string; '18': string; '19': string }[];
  };
  ties: Tie[];
  notes: string[];
}

export interface PayrollYear {
  form940: Form940;
  w2Totals: W2Totals;
}

/** Form 940's lines, in the form's order (Parts 1, 2, 3, 4), with their keys. */
export const FORM_940_LINES: readonly string[] = [
  '1a',
  '1b',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '10',
  '11',
  '12',
  '13',
  '14',
  '15',
];
/** Part 5: the liability by quarter, when line 12 is over $500. */
export const FORM_940_PART5: readonly string[] = [
  '16a',
  '16b',
  '16c',
  '16d',
  '17',
];
/** Lines whose value isn't money: a state's code, a box ticked. */
export const FORM_940_NOT_MONEY = new Set(['1a', '1b', '2']);

/** The W-3's money boxes, in order. */
export const W3_BOXES = ['1', '2', '3', '4', '5', '6', '7'] as const;

/**
 * The tie the owner is likeliest to meet: FUTA Payable short by exactly
 * line 11 (the provider accrued 0.6% only, not the credit reduction).
 * The amount to accrue by a journal entry, or null.
 */
export function creditReductionShort(f: Form940): string | null {
  const x = f.ties.find((t) => t.tie === 'futa_account');
  const l11 = f.lines?.['11'];
  if (!x || x.ok || !l11 || Number(l11) === 0 || x.difference === null)
    return null;
  return Math.abs(Number(x.difference) + Number(l11)) < 0.005 ? l11 : null;
}

/** A W-3 tie's box ('box_4' → '4'); null for the runs' tie. */
export const w3TieBox = (tie: string) => /^box_(\d+)$/.exec(tie)?.[1] ?? null;

/**
 * The year as a CSV: the preview words, Form 940's lines, Schedule A,
 * the runs not given a state, the deposits by quarter, its ties; the
 * W-3's boxes, states, localities and ties. Plain values, as the views
 * give them.
 */
export function payrollYearCsv(p: PayrollYear): string {
  const f = p.form940;
  const w = p.w2Totals;
  const rows: string[][] = [
    ['preview', f.words],
    ['year', String(f.year)],
    ['form940Applies', f.applies ? 'yes' : 'no'],
    [],
    ['line', 'value'],
    ...(f.lines
      ? [...FORM_940_LINES, ...FORM_940_PART5].map((l) => [
          l,
          f.lines?.[l] ?? '',
        ])
      : []),
    [],
    ['scheduleA', 'state', 'futaWages', 'reduction', 'amount'],
    ...f.scheduleA.map((s) => [
      'scheduleA',
      s.state,
      s.futaWages,
      s.reduction,
      s.amount,
    ]),
    ...f.unallocated.map((u) => [
      'unallocated',
      u.run,
      u.futaWages,
      u.states.join(' '),
    ]),
    [],
    [
      'quarter',
      'liability',
      'carriedIn',
      'amountDue',
      'due',
      'paid',
      'paidOn',
      'status',
      'daysLate',
    ],
    ...f.quarters.map((q) => [
      q.quarter,
      q.liability,
      q.carriedIn,
      q.amountDue,
      q.due ?? '',
      q.paid,
      q.paidOn ?? '',
      q.status,
      q.daysLate === null ? '' : String(q.daysLate),
    ]),
    [],
    ['tie', 'ok', 'expected', 'actual', 'difference'],
    ...[...f.ties, ...w.ties].map((x) => [
      x.tie,
      x.ok ? 'yes' : 'no',
      x.expected ?? '',
      x.actual ?? '',
      x.difference ?? '',
    ]),
    [],
    ['w3 box', 'value'],
    ...W3_BOXES.map((b) => [b, w.w3[b]]),
    ['c', w.w3.c === null ? '' : String(w.w3.c)],
    ...w.w3.states.map((s) => ['state', s.state, s['16'], s['17']]),
    ...w.w3.localities.map((l) => ['locality', l.locality, l['18'], l['19']]),
  ];
  return `${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

/** "Payroll-taxes-2026-year.csv". */
export const payrollYearFileName = (p: PayrollYear) =>
  `Payroll-taxes-${p.form940.year}-year.csv`;
