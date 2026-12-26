/**
 * Issue 309: comparisons with the old trial balance, as
 * `GET /api/view/old-books` gives them (agent-tools/oldBooks). Amounts are
 * exact decimal text, debit positive.
 */
export type OldBooksOutcome =
  | 'MATCHES'
  | 'MATCHES_APART_FROM_ROUNDING'
  | 'DOES_NOT_MATCH';
export interface OldBooksHead {
  comparison: string;
  /** The balances with which the books open on `day`, or a period to `day`. */
  kind: 'opening' | 'period';
  fromDate: string | null;
  day: string;
  comparedAt: string;
  comparedBy: string;
  fileName: string;
  outcome: OldBooksOutcome;
  changedSince: ('posted' | 'cancelled' | 'accounts' | 'other')[];
}
export interface OldBooksFigure {
  old: string | null;
  pacioli: string | null;
  difference: string;
  /** The import's. */
  ofItRounding: string;
  /** The old software's, where the old journal shows it. */
  ofOldRounding?: string;
  unexplained: string;
}
export interface OldBooksLine extends OldBooksFigure {
  code: string;
  name: string;
  agreesWithin: string | null;
}
export const MEASURES = ['opening', 'debit', 'credit', 'closing'] as const;
export type Measure = typeof MEASURES[number];
export interface OldBooksPeriodLine {
  code: string;
  name: string;
  /** Null: it agrees there. */
  figures: Record<Measure, OldBooksFigure | null>;
  /** Its balances agree; debit and credit are both off by this. */
  sameOnBothSides: string | null;
  agreesWithin: string | null;
  /** Accounts that are in its figures too. */
  comparedWith: string[];
}
interface MovedCode {
  from: string;
  to: string;
  amount: string | null;
}
export interface OldBooksSides {
  debit: string;
  credit: string;
}
/** A voucher of the old journal, or an entry, that makes the two differ. */
export interface OldBooksCause {
  kind:
    | 'notPosted'
    | 'otherPeriod'
    | 'fromOtherPeriod'
    | 'otherDay'
    | 'otherAccount'
    | 'otherAmount'
    | 'onlyInPacioli'
    | 'sameChange';
  certainty: 'shown';
  voucher: {
    no: string;
    date: string;
    description: string;
    rows: number[];
    refusal: string | null;
    state: 'posted' | 'draft' | 'cancelled' | 'gone' | 'notImported';
    document: string | null;
  } | null;
  entry: { document: string; schema: string; date: string } | null;
  lines: {
    code: string;
    old: OldBooksSides | null;
    pacioli: OldBooksSides | null;
  }[];
  /** Only in Pacioli, but the old trial balance has it too. */
  inOldBalance?: boolean;
  /** Not imported, and no other entry here has its day, number or sum. */
  nothingLikeIt?: boolean;
}
export interface OldBooksAccountCauses {
  code: string;
  explained: OldBooksSides;
  /** What the old journal has more than the old trial balance. */
  rest: OldBooksSides;
  /** Of `rest`, what the old software rounded in its trial balance. */
  ofOldRounding?: OldBooksSides;
}
export interface OldBooksCauses {
  vouchers: number;
  /** Those that an import made an entry of. */
  recognised: number;
  ofOtherDays: number;
  sameFigures: number;
  unreadableRows: { row: number; message: string }[];
  found: OldBooksCause[];
  more: number;
  accounts: OldBooksAccountCauses[];
  skippedNumbers: {
    certainty: 'possible';
    numbers: string[];
    more: number;
  } | null;
}
type Part = 'opening' | 'period' | 'closing';
export type OldFileProblem =
  | { kind: 'unreadable'; row: number; code: string }
  | { kind: 'twice'; code: string; rows: number[] }
  | { kind: 'row'; row: number; code: string; by: string }
  | { kind: 'parent'; code: string; part: Part; by: string }
  | { kind: 'sides'; part: Part; by: string }
  | { kind: 'left out'; row: number; text: string };
interface OldBooksCommon extends OldBooksHead {
  file: { name: string; sha256: string; givenBy: string; isKept: boolean };
  heading: string[];
  fileTotals: {
    periodDebit: string;
    periodCredit: string;
    closingDebit: string;
    closingCredit: string;
  };
  fileProblems: OldFileProblem[];
  fileRounding: OldFileProblem[];
  columnsReversed: boolean;
  otherCodes: MovedCode[];
  /** Last year's result, moved from 4212 to 4211 in one of the books. */
  lastYearsResultMoved: string | null;
  openingDrafts: string[];
  postedBefore: { rows: number; first: string } | null;
  foreign: {
    compared: {
      code: string;
      currency: string;
      old: string;
      pacioli: string;
      difference: string;
    }[];
    notCompared: { code: string; currency: string; pacioli: string }[];
  };
}
export interface OldBooksOpening extends OldBooksCommon {
  kind: 'opening';
  differences: OldBooksLine[];
  rounded: OldBooksLine[];
  bothSides: { code: string; debit: string; credit: string }[];
  notClosed: string[];
  isYearStart: boolean;
}
export interface OldBooksPeriod extends OldBooksCommon {
  kind: 'period';
  fromDate: string;
  /** The old journal given with it; null: none was. */
  journalFile: { name: string; sha256: string; isKept: boolean } | null;
  causes: OldBooksCauses | null;
  differences: OldBooksPeriodLine[];
  rounded: OldBooksPeriodLine[];
  balancesAgree: boolean;
  /** What is left can be the old software's rounding of earlier days. */
  roundedBefore?: { compareFrom: string } | null;
  bothSides: {
    code: string;
    at: 'opening' | 'closing';
    debit: string;
    credit: string;
  }[];
  /** Codes that an import joined, where only their sum can be compared. */
  comparedTogether: {
    codes: string[];
    movedByImport: MovedCode[];
    movedByOldBooks: MovedCode[];
    apartAtEnd: MovedCode[];
  }[];
  closedOnlyInOldBooks: boolean;
  /** An import's change of codes that was then entered in Pacioli too. */
  movedTwice: MovedCode[];
  /** Documents of these days that weren't posted. */
  draftDocuments: { count: number; names: string[] };
}
export type OldBooksComparison = OldBooksOpening | OldBooksPeriod;
export interface OldBooks {
  comparison: OldBooksComparison | null;
  comparisons: OldBooksHead[];
}

const NOT_PROVEN = [
  'oldBooks',
  'parties',
  'openInvoices',
  'stockAndAssets',
  'loans',
  'foreign',
  'bankAndReturns',
] as const;
export const notProvenOf = (kind: OldBooksHead['kind']): string[] =>
  kind === 'period'
    ? ['oldBooksPeriod', 'twoMistakes', ...NOT_PROVEN.slice(1)]
    : [...NOT_PROVEN];
/** Rows of a list before the rest is only counted. */
export const SHOWN = 100;

/** One account of the page's table, with its figures that differ, in order. */
export interface OldBooksGroup {
  code: string;
  name: string;
  within: string | null;
  bothBy: string | null;
  comparedWith: string[];
  /** `measure` null: the balance with which the books open. */
  figures: (OldBooksFigure & { measure: Measure | null })[];
}
export function groupsOf(
  c: OldBooksComparison,
  of: 'differences' | 'rounded'
): OldBooksGroup[] {
  if (c.kind === 'opening')
    return c[of].map((l) => ({
      code: l.code,
      name: l.name,
      within: l.agreesWithin,
      bothBy: null,
      comparedWith: [],
      figures: [{ ...l, measure: null }],
    }));
  return c[of].map((l) => ({
    code: l.code,
    name: l.name,
    within: l.agreesWithin,
    bothBy: l.sameOnBothSides,
    comparedWith: l.comparedWith,
    figures: MEASURES.flatMap((measure) => {
      const f = l.figures[measure];
      return f ? [{ ...f, measure }] : [];
    }),
  }));
}

type Words = (key: string, params?: Record<string, string | number>) => string;
const absolute = (n: string) => (n.startsWith('-') ? n.slice(1) : n);

/** What is wrong in the file, one sentence each. */
export function problemWords(
  p: OldFileProblem,
  t: Words,
  amount: (n: string) => string
): string {
  if (p.kind === 'unreadable')
    return t('oldBooks.problem.unreadable', { row: p.row, code: p.code });
  if (p.kind === 'twice')
    return t('oldBooks.problem.twice', {
      code: p.code,
      rows: p.rows.join(', '),
    });
  if (p.kind === 'left out')
    return t('oldBooks.problem.leftOut', { row: p.row, text: p.text });
  const by = amount(absolute(p.by));
  if (p.kind === 'row')
    return t('oldBooks.problem.row', { row: p.row, code: p.code, amount: by });
  const part = t(`oldBooks.part.${p.part}`);
  if (p.kind === 'parent')
    return t('oldBooks.problem.parent', { code: p.code, part, amount: by });
  return t(
    p.by.startsWith('-')
      ? 'oldBooks.problem.moreCredit'
      : 'oldBooks.problem.moreDebit',
    { part, amount: by }
  );
}

/** Of an entry: what it is, and what differs, as facts of both books. */
export function causeWords(
  x: OldBooksCause,
  t: Words,
  day: (iso: string) => string
): { title: string; what: string } {
  const v = x.voucher;
  const title = v
    ? t(v.no ? 'oldBooks.cause.voucher' : 'oldBooks.cause.rows', {
        no: v.no,
        rows: v.rows.join(', '),
        // One of another period: as it is posted here.
        day: day(
          x.kind === 'fromOtherPeriod' && x.entry ? x.entry.date : v.date
        ),
      })
    : t('oldBooks.cause.voucher', {
        no: x.entry!.document,
        day: day(x.entry!.date),
      });
  if (x.kind === 'notPosted' && v)
    return {
      title,
      what: t(
        x.nothingLikeIt
          ? 'oldBooks.cause.nothingLikeIt'
          : `oldBooks.cause.${v.state}`
      ),
    };
  // The same accounts on the same sides: only how much.
  if (
    x.kind === 'otherAmount' &&
    x.entry &&
    x.lines.every(
      ({ old: a, pacioli: b }) =>
        a &&
        b &&
        isZero(a.debit) === isZero(b.debit) &&
        isZero(a.credit) === isZero(b.credit)
    )
  )
    return {
      title,
      what: t('oldBooks.cause.amount', { document: x.entry.document }),
    };
  if (x.kind === 'sameChange')
    return {
      title,
      what: t(
        v ? 'oldBooks.cause.changeInOld' : 'oldBooks.cause.changeInPacioli'
      ),
    };
  const has = (side: 'old' | 'pacioli') =>
    x.lines
      .filter((l) => {
        const [a, b] = [l.old, l.pacioli];
        return (
          l[side] && !(a && b && a.debit === b.debit && a.credit === b.credit)
        );
      })
      .map((l) => l.code)
      .join(', ');
  const on = x.kind === 'fromOtherPeriod' ? v?.date : x.entry?.date;
  const what = t(`oldBooks.cause.${x.kind}`, {
    posted: has('pacioli'),
    old: has('old'),
    day: on ? day(on) : '',
  });
  return {
    title,
    what: x.inOldBalance ? `${what}. ${t('oldBooks.inOldBalance')}` : what,
  };
}

const isZero = (n: string) => !/[1-9]/.test(n);
/**
 * A difference in its parts, where it has more than one or the rounding isn't
 * the import's: whose rounding it is, and what is left.
 */
export function partsOf(f: OldBooksFigure): { key: string; amount: string }[] {
  const old = f.ofOldRounding ?? '0';
  if (isZero(old) && (isZero(f.ofItRounding) || isZero(f.unexplained)))
    return [];
  return [
    { key: 'oldBooks.rounding.import', amount: f.ofItRounding },
    { key: 'oldBooks.rounding.oldBooks', amount: old },
    { key: 'oldBooks.rounding.rest', amount: f.unexplained },
  ].filter(({ amount }) => !isZero(amount));
}
/** Any of it is the old software's rounding. */
export const hasOldRounding = (c: OldBooksComparison): boolean =>
  c.kind === 'period' &&
  [...c.differences, ...c.rounded].some((l) =>
    MEASURES.some((m) => !isZero(l.figures[m]?.ofOldRounding ?? '0'))
  );
/** Where the two old files differ: by the old software's rounding, or not. */
export function restsOf(
  { accounts }: OldBooksCauses,
  of: 'rounding' | 'unknown'
): OldBooksAccountCauses[] {
  return accounts
    .map((a) => {
      const side = (s: 'debit' | 'credit') =>
        isZero(a.ofOldRounding?.[s] ?? '0') === (of === 'unknown')
          ? a.rest[s]
          : '0';
      return { ...a, rest: { debit: side('debit'), credit: side('credit') } };
    })
    .filter(({ rest }) => !isZero(rest.debit) || !isZero(rest.credit));
}
/** "70 Dr", "70 Dr, 20 Cr"; an account that isn't in it: so. */
export function sidesWords(
  s: OldBooksSides | null,
  t: Words,
  amount: (n: string) => string
): string {
  if (!s) return t('oldBooks.notThere');
  const out = [
    ...(isZero(s.debit) ? [] : [`${amount(s.debit)} ${t('side.dr')}`]),
    ...(isZero(s.credit) ? [] : [`${amount(s.credit)} ${t('side.cr')}`]),
  ];
  return out.join(', ') || amount('0');
}

/** How the old journal and the old trial balance differ on one account. */
export function restWords(
  { code, rest }: OldBooksAccountCauses,
  t: Words,
  amount: (n: string) => string
): string {
  return (['debit', 'credit'] as const)
    .filter((side) => !isZero(rest[side]))
    .map((side) =>
      t(
        rest[side].startsWith('-') ? 'oldBooks.restLess' : 'oldBooks.restMore',
        {
          code,
          side: t(`oldBooks.figure.${side}`),
          amount: amount(absolute(rest[side])),
        }
      )
    )
    .join(' ');
}

const REFUSED = [
  'FILE_MISSING',
  'OPENING_NOT_POSTED',
  'NO_OPENING',
  'NOTHING_POSTED',
  'CODES_CHANGED',
];
/** The words for a refusal of "Compare again"; null: the usual ones. */
export function againRefusedKey(details: unknown): string | null {
  const reason = (details as { reason?: unknown } | null | undefined)?.reason;
  return typeof reason === 'string' && REFUSED.includes(reason)
    ? `oldBooks.refused.${reason}`
    : null;
}
