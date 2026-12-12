/**
 * ui r150 (issue 103, from core r104): the year on Payroll taxes: Form 940
 * (FUTA) and the W-3's totals, as the read-only views give them
 * (`GET /api/view/form-940?year`, `GET /api/view/w2-totals?year`). Every
 * figure is a preview for a US preparer: nothing here files or pays.
 * Nothing per person: the W-2 view has no employees, and none is asked for.
 */
import { translate } from './i18n';
import { toUnits, unitsToString } from './money';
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
  /**
   * core r107 item 3 (ui r185, words-r185 W1b): a deposit that went to an
   * earlier year's FUTA first (`f940_deposit_to_earlier_year`), by code.
   */
  notes?: string[];
  noteCodes?: PayrollNote[];
}

/** ui r185: a quarter's own notes, to show under its row (by code). */
export function quarterNotes(q: Form940Quarter): ShownNote[] {
  return (q.noteCodes ?? []).map((c, i) => ({
    place: 'due' as const,
    code: c.code,
    params: c.params,
    text: q.notes?.[i] ?? '',
  }));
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
  /** core r105: each note's code and params, index by index. */
  noteCodes?: PayrollNote[];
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
  /** core r105: each note's code and params, index by index. */
  noteCodes?: PayrollNote[];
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
 * ui r150b (Product/UX S3-2): a quarter with no liability, nothing carried
 * in and nothing paid has nothing due (the view says carried or paid).
 */
export const nothingDue = (q: Form940Quarter) =>
  [q.liability, q.carriedIn, q.paid].every((v) => Number(v) === 0);

/** A note as core r105 codes it: index by index with the English `notes`. */
export interface PayrollNote {
  code: string;
  params: Record<string, string | number | string[]>;
}

/** Where a note shows: beside the figure it qualifies. */
export type NotePlace = 'line13' | 'scheduleA' | 'due' | 'form' | 'w3';

/**
 * The notes the sheet already says in the reader's language (Product/UX
 * r150: don't show them twice): lines 4 and 5, 9 and 10, Part 5 left
 * blank, no FUTA (the page's words), and the W-2's per person, boxes 8–14
 * and box c.
 */
export const NOTES_SAID = new Set([
  'us_nonprofit_no_futa',
  'f940_no_futa_account',
  'f940_lines_4_5',
  'f940_lines_9_10',
  'f940_part5_blank',
  'w2_no_employee_totals',
  'w2_boxes_8_14',
  'w2_box_c_null',
]);
/** The coded notes the page words (`payrollTaxes.note.<code>`), and where. */
export const NOTE_PLACES: Record<string, NotePlace> = {
  f940_early_deposits: 'line13',
  f940_earlier_year_first: 'line13',
  f940_credit_reduction: 'scheduleA',
  holidays_unknown: 'due',
  w2_runs_without_totals: 'w3',
};

/** A note to show: worded by its code, or (an unknown code) in English. */
export interface ShownNote {
  place: NotePlace;
  /** Null: no words for it here; show `text`, in English (lang="en"). */
  code: string | null;
  params: PayrollNote['params'];
  text: string;
}

/**
 * ui r152 (Product/UX r151 S4-2): a coded note in words, one wording for
 * the sheet (the reader's language and money) and the CSV (English, plain
 * figures); null when the code has no words here (the view's English then).
 */
export function codedNoteWords(
  n: ShownNote,
  tr: (key: string, vars: Record<string, string>) => string,
  fmt: {
    money: (v: string | number) => string;
    rate: (r: string) => string;
    /** Form 940's own year and first day, for the earlier-year note. */
    form?: { year: number | string; from: string };
  }
): string | null {
  if (!n.code) return null;
  const q = n.params as Record<string, unknown>;
  const list = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
  const money = (v: unknown) =>
    typeof v === 'string' || typeof v === 'number' ? fmt.money(v) : '';
  if (n.code === 'f940_earlier_year_first')
    return earlierYearWords(q, tr, money, fmt.form);
  const reductions = list(q.reductions);
  const key = `payrollTaxes.note.${n.code}`;
  const words = tr(key, {
    year: String(q.year ?? ''),
    amount: money(q.amount),
    // A day: the translator writes it the language's way.
    before: String(q.before ?? ''),
    // ui r185: a quarter's deposit that went to an earlier year (its day).
    date: String(q.date ?? ''),
    shortfall: money(q.shortfall),
    took: money(q.took),
    rates: list(q.states)
      .map((st, i) => `${st} ${fmt.rate(reductions[i] ?? '0')}`)
      .join(', '),
    years: list(q.years).join(', '),
    kept: String(q.kept ?? ''),
    total: String(q.total ?? ''),
    runs: list(q.without).join(', '),
  });
  return words === key ? null : words;
}

/**
 * ui r185 (Product/UX core r111 S3; words-r185 W1; core r108/r108b/r110/
 * r111): Form 940's note on an earlier year paid first, in three
 * sentences, each its own key: the year's form (and what of it was paid
 * by its due date, when anything was); what went to it (took, took and
 * the rest, or the rest alone), never "up to"; then the way out. Null
 * without this year's form (the view's English then).
 */
function earlierYearWords(
  q: Record<string, unknown>,
  tr: (key: string, vars: Record<string, string>) => string,
  money: (v: unknown) => string,
  form: { year: number | string; from: string } | undefined
): string | null {
  const took = toUnits(String(q.took ?? '')) ?? 0n;
  const rest = toUnits(String(q.rest ?? '')) ?? 0n;
  const paid = toUnits(String(q.paid ?? '')) ?? 0n;
  if (!form || took + rest <= 0n) return null;
  const vars = {
    year: String(q.year ?? ''),
    form: money(q.form),
    shortfall: money(q.shortfall),
    paid: money(q.paid),
    due: String(q.due ?? ''),
    took: money(q.took),
    rest: money(q.rest),
    total: money(unitsToString(took + rest)),
    from: form.from,
    thisYear: String(form.year),
  };
  return [
    tr(
      paid > 0n
        ? 'payrollTaxes.f940Year.formPaid'
        : 'payrollTaxes.f940Year.form',
      vars
    ),
    tr(
      took > 0n && rest > 0n
        ? 'payrollTaxes.f940Year.tookRest'
        : took > 0n
        ? 'payrollTaxes.f940Year.took'
        : 'payrollTaxes.f940Year.rest',
      vars
    ),
    tr('payrollTaxes.f940Year.outside', vars),
  ].join(' ');
}

/** The CSV's words for a shown note: ours in English, else the view's. */
const csvNoteText = (
  n: ShownNote,
  form?: { year: number | string; from: string }
) =>
  codedNoteWords(n, (k, v) => translate('en', k, v), {
    money: (v) => String(v),
    rate: (r) => `${(Number(r) * 100).toFixed(1)}%`,
    form,
  }) ?? n.text;

/**
 * The view's notes the sheet shows, each by its code beside its figure;
 * a note with no code, or one the page has no words for, shows in English
 * where `fallback` says (under its table).
 */
export function shownNotes(
  notes: string[],
  codes: PayrollNote[] | undefined,
  fallback: 'form' | 'w3'
): ShownNote[] {
  const out: ShownNote[] = [];
  notes.forEach((text, i) => {
    const c = codes?.[i];
    if (c && NOTES_SAID.has(c.code)) return;
    const place = c ? NOTE_PLACES[c.code] : undefined;
    out.push(
      place && c
        ? { place, code: c.code, params: c.params, text }
        : { place: fallback, code: null, params: {}, text }
    );
  });
  return out;
}

/** The W-3 ties in box order; a box's own tie before its runs' tie. */
export function w3TiesInOrder(ties: Tie[]): Tie[] {
  const key = (x: Tie) => {
    const m = /^box_(\d+)(_.*)?$/.exec(x.tie);
    return m ? Number(m[1]) + (m[2] ? 0.5 : 0) : 99;
  };
  return [...ties].sort((x, z) => key(x) - key(z));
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
  // ui r151 (Product/UX r150 recheck S4 2): the notes beside line 13 and
  // Schedule A on the sheet, in the file's note column (the view's English).
  const notes = shownNotes(f.notes, f.noteCodes, 'form');
  const noteAt = (place: NotePlace) =>
    notes
      .filter((n) => n.place === place)
      .map((n) => csvNoteText(n, f))
      .join(' ');
  const rows: string[][] = [
    ['preview', f.words],
    ['year', String(f.year)],
    ['form940Applies', f.applies ? 'yes' : 'no'],
    [],
    ['line', 'value', 'note'],
    ...(f.lines
      ? [...FORM_940_LINES, ...FORM_940_PART5].map((l) => {
          const v = f.lines?.[l] ?? null;
          const note =
            v === null
              ? CSV_BLANK[l] ?? ''
              : l === '13'
              ? noteAt('line13')
              : '';
          return [l, v ?? '', note];
        })
      : []),
    [],
    ['scheduleA', 'state', 'futaWages', 'reduction', 'amount', 'note'],
    ...f.scheduleA.map((s, i) => [
      'scheduleA',
      s.state,
      s.futaWages,
      s.reduction,
      s.amount,
      // The note once, on the first state's row.
      i === 0 ? noteAt('scheduleA') : '',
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
    // Product/UX r150 recheck S4 1: the W-3's ties in box order, as shown.
    ...[...f.ties, ...w3TiesInOrder(w.ties)].map((x) => [
      x.tie,
      x.ok ? 'yes' : 'no',
      x.expected ?? '',
      x.actual ?? '',
      x.difference ?? '',
    ]),
    [],
    ['w3 box', 'value'],
    ...W3_BOXES.map((b) => [b, w.w3[b]]),
    w.w3.c === null ? ['c', '', CSV_BLANK.c] : ['c', String(w.w3.c)],
    ...w.w3.states.map((s) => ['state', s.state, s['16'], s['17']]),
    ...w.w3.localities.map((l) => ['locality', l.locality, l['18'], l['19']]),
  ];
  return `${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

/**
 * ui r150b (Product/UX S4): why a CSV cell is blank, as the page says it.
 * Plain English, as the file's other values are the views'.
 */
const CSV_BLANK: Record<string, string> = {
  '4': "not in the books: needs each employee's year (exempt payments)",
  '5': "not in the books: needs each employee's year (what passed $7,000)",
  c: 'not known: the company keeps no employee totals',
};

/** "Payroll-taxes-2026-year.csv". */
export const payrollYearFileName = (p: PayrollYear) =>
  `Payroll-taxes-${p.form940.year}-year.csv`;
