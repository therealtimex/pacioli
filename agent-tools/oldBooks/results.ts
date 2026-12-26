/**
 * Issue 309: what a comparison says, as it is kept and answered: the balances
 * with which the books open, or a period. Refused when the file isn't what it
 * was taken for, or when the books aren't ready: nothing is kept then.
 */
import type { Fyo } from 'fyo';
import { fiscalYearStartOn, isFiscalYearStartOn } from 'models/fiscalYear';
import { Units, ZERO, formatUnits, parseUnits } from '../decimal';
import { AgentToolError, fieldError } from '../errors';
import { companyDecimals } from '../tools/imports';
import { OpeningBooks, chartOf, openingBooks } from './books';
import { Causes, Sides, findCauses } from './causes';
import { Line, Move, compareOpening } from './compareOpening';
import { MEASURES, PeriodLine, Together, comparePeriod } from './comparePeriod';
import { FileProblem, OldFile, readOldFile } from './file';
import { OldJournal, readOldJournal } from './journal';
import {
  OldRounding,
  canBeOfEarlierDays,
  withOldRounding,
} from './oldRounding';
import { PeriodBooks, periodBooks } from './periodBooks';

export interface ForeignGiven {
  code: string;
  currency: string;
  foreign: string;
}
/** What was given with the file, enough to compare it again. */
export interface Given {
  delimiter: string;
  foreignBalances: ForeignGiven[];
  /** Another period or unit in the heading, and the Human said it is right. */
  headingConfirmed: boolean;
  /** A period's first day; without it, the balances with which books open. */
  from?: string;
  /** The old journal that came with it, kept as its own file. */
  journal?: { fileName: string; sha256: string };
  /** Who gave the file, and the comparison with which it came. */
  by: string;
  first: string;
}

const dayAt = (day: string, days: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
export const refuse = (
  reason: string,
  message: string,
  details: Record<string, unknown> = {}
) =>
  new AgentToolError('CONFLICT', `${message} Nothing was kept.`, {
    reason,
    ...details,
  });
const money = (u: Units) => formatUnits(u);

/** `days`: those that its heading should name, the last one last. */
function checkFile(file: OldFile, days: string[], given: Given) {
  if (!file.rows.length)
    throw fieldError(
      'trialBalance',
      'no rows with an account code were found in the file'
    );
  if (file.isOtherLayout)
    throw refuse(
      'OTHER_LAYOUT',
      'This file has another layout: on most rows, opening + debit - credit isn’t the closing balance. Expected columns: account code, name, opening debit, opening credit, period debit, period credit, closing debit, closing credit. Ask the Human for a file in this layout, or which column is which; don’t reorder them by guessing.'
    );
  if (given.headingConfirmed) return;
  const end = days[days.length - 1];
  const missing = days.filter((d) => !file.dates.includes(d));
  const asks = [
    file.heading.length && !file.dates.length
      ? 'its heading has no date that can be read'
      : file.heading.length && missing.length
      ? `its heading has the dates ${file.dates.join(', ')}, not ${missing.join(
          ' and '
        )}`
      : '',
    file.unit ? `its heading says "${file.unit}"` : '',
  ].filter(Boolean);
  if (asks.length)
    throw refuse(
      'ASK_FIRST',
      `Ask the Human before comparing: ${asks.join(', and ')}. Is this the ${
        days.length > 1
          ? `trial balance from ${days[0]} to ${end}`
          : `closing trial balance at ${end}`
      }, in whole amounts? If so, compare again with headingConfirmed true.`,
      { heading: file.heading, dates: file.dates, unit: file.unit }
    );
}

function checkBooks(books: OpeningBooks, day: string) {
  const posted = books.entries.filter((e) => e.isPosted);
  if (!posted.length && books.entries.length)
    throw refuse(
      'OPENING_NOT_POSTED',
      `The opening entry of ${day} (${books.entries
        .map((e) => e.name)
        .join(
          ', '
        )}) is still a draft, so every account would differ. Compare once it is approved and posted.`,
      { drafts: books.entries.map((e) => e.name) }
    );
  if (!posted.length && !books.before)
    throw refuse(
      'NO_OPENING',
      `There is no opening entry on ${day} and nothing is posted before that day. Check the date: it is the first day of the books in Pacioli.`
    );
  checkMoves(books);
}

function checkMoves({ movesLost }: Pick<OpeningBooks, 'movesLost'>) {
  if (movesLost)
    throw refuse(
      'CODES_CHANGED',
      'The opening came from Circular 200, which put balances under other codes, and what went where isn’t kept any more. Compared account by account, the result would be wrong.'
    );
}

const lineOut = (l: Line) => ({
  code: l.code,
  name: l.name,
  old: l.old === null ? null : money(l.old),
  pacioli: l.pacioli === null ? null : money(l.pacioli),
  difference: money(l.by),
  ofItRounding: money(l.rounding),
  unexplained: money(l.rest),
  /** The nearest account above it that agrees as a whole. */
  agreesWithin: l.within,
});
const sidesOut = (x: Sides) => ({
  debit: money(x.debit),
  credit: money(x.credit),
});
/** Of a long list, the largest: the rest is counted. */
const TOLD = 200;
const causesOut = (
  journal: OldJournal,
  { causes, accounts, gaps, sameFigures }: Causes,
  rounded: OldRounding['byAccount']
) => {
  const ofRounding = (code: string) =>
    rounded.get(code) ?? { debit: ZERO, credit: ZERO };
  const isLeft = accounts.some(
    ({ code, rest }) =>
      rest.debit !== ofRounding(code).debit ||
      rest.credit !== ofRounding(code).credit
  );
  return {
    vouchers: journal.vouchers.length,
    /** With an import's record. None: not the file that was imported. */
    recognised: journal.vouchers.filter((v) => v.document !== null).length,
    /** Vouchers of other days in the file: not compared. */
    ofOtherDays: journal.outside.length,
    /** Not made by an import, but on days that come to the same here. */
    sameFigures,
    unreadableRows: journal.unreadable.slice(0, TOLD),
    found: causes.slice(0, TOLD).map((x) => ({
      kind: x.kind,
      /** A fact about the entry; it doesn't say which book is right. */
      certainty: 'shown' as const,
      voucher: x.voucher,
      entry: x.entry,
      ...(x.inOldBalance ? { inOldBalance: true } : {}),
      ...(x.nothingLikeIt ? { nothingLikeIt: true } : {}),
      lines: x.lines.map((l) => ({
        code: l.code,
        old: l.old && sidesOut(l.old),
        pacioli: l.pacioli && sidesOut(l.pacioli),
      })),
    })),
    more: Math.max(causes.length - TOLD, 0),
    /** By account: what `found` explains, and what the two old files leave. */
    accounts: accounts.map((a) => ({
      code: a.code,
      explained: sidesOut(a.explained),
      rest: sidesOut(a.rest),
      /** Of `rest`, what the old software rounded in its trial balance. */
      ...(rounded.has(a.code)
        ? { ofOldRounding: sidesOut(ofRounding(a.code)) }
        : {}),
    })),
    /** Only while something is left: a voucher may be missing in the journal. */
    skippedNumbers: isLeft
      ? {
          certainty: 'possible' as const,
          numbers: gaps.slice(0, TOLD),
          more: Math.max(gaps.length - TOLD, 0),
        }
      : null,
  };
};
const periodLineOut = (l: PeriodLine) => ({
  code: l.code,
  name: l.name,
  /** Accounts that are in its figures: see `comparedTogether`. */
  comparedWith: l.comparedWith,
  /** Null: it agrees there. */
  figures: Object.fromEntries(
    MEASURES.map((m) => {
      const f = l.figures[m];
      if (!f) return [m, null];
      const { old, pacioli, difference, ofItRounding, unexplained } =
        lineOut(f);
      return [
        m,
        {
          old,
          pacioli,
          difference,
          ofItRounding,
          ...(f.oldRounding ? { ofOldRounding: money(f.oldRounding) } : {}),
          unexplained,
        },
      ];
    })
  ) as Record<
    typeof MEASURES[number],
    | (Omit<ReturnType<typeof lineOut>, 'code' | 'name' | 'agreesWithin'> & {
        /** The old software's own, where the old journal shows it. */
        ofOldRounding?: string;
      })
    | null
  >,
  /** Balances agree; debit and credit are both off by this. */
  sameOnBothSides: l.bothBy === null ? null : money(l.bothBy),
  agreesWithin: l.within,
});
const problemOut = (p: FileProblem) =>
  'by' in p ? { ...p, by: money(p.by) } : p;

function foreignOf(books: OpeningBooks, given: ForeignGiven[]) {
  const wanted = new Map<string, ForeignGiven & { amount: Units }>();
  given.forEach((g, i) => {
    const code = g.code.trim();
    const amount = parseUnits(g.foreign);
    const currency = g.currency.trim().toUpperCase();
    const at = `foreignBalances[${i}]`;
    if (amount === null) throw fieldError(`${at}.foreign`, 'not a number');
    if (wanted.has(code))
      throw fieldError(`${at}.code`, `${code} is given twice`);
    wanted.set(code, { code, currency, foreign: g.foreign, amount });
  });
  const compared: {
    code: string;
    currency: string;
    old: string;
    pacioli: string;
    difference: string;
  }[] = [];
  const notCompared: { code: string; currency: string; pacioli: string }[] = [];
  for (const b of books.foreign) {
    const g = wanted.get(b.code);
    wanted.delete(b.code);
    if (!g) {
      const { code, currency } = b;
      notCompared.push({ code, currency, pacioli: money(b.foreign) });
      continue;
    }
    if (g.currency !== b.currency)
      throw fieldError(
        'foreignBalances',
        `account ${b.code} is in ${b.currency} in Pacioli, not ${g.currency}`
      );
    compared.push({
      code: b.code,
      currency: b.currency,
      old: money(g.amount),
      pacioli: money(b.foreign),
      difference: money(b.foreign - g.amount),
    });
  }
  // One that Pacioli has nothing on: a difference against zero.
  for (const g of wanted.values())
    if (g.amount !== ZERO)
      compared.push({
        code: g.code,
        currency: g.currency,
        old: money(g.amount),
        pacioli: money(ZERO),
        difference: money(-g.amount),
      });
  return { compared, notCompared };
}

const fileOut = (file: OldFile) => ({
  heading: file.heading,
  dates: file.dates,
  unit: file.unit,
  /** Over the top accounts: to check against the old paper. */
  fileTotals: {
    openingDebit: money(file.totals.openDr),
    openingCredit: money(file.totals.openCr),
    periodDebit: money(file.totals.periodDr),
    periodCredit: money(file.totals.periodCr),
    closingDebit: money(file.totals.closeDr),
    closingCredit: money(file.totals.closeCr),
  },
  accountsInFile: file.rows.length,
  fileProblems: file.problems.map(problemOut),
  fileRounding: file.rounding.map(problemOut),
});
const movesOut = (moves: Move[]) =>
  moves
    .filter((m) => m.from !== m.to)
    .map((m) => ({
      from: m.from,
      to: m.to,
      amount: m.amount === null ? null : money(m.amount),
    }));
const togetherOut = (g: Together) => ({
  codes: g.codes,
  movedByImport: movesOut(g.moves),
  movedByOldBooks: movesOut(g.inOld),
  /** On `to` in Pacioli and on `from` in the old books: a match hides it. */
  apartAtEnd: movesOut(g.atEnd),
});
const entriesOut = (books: Pick<OpeningBooks, 'entries' | 'before'>) => ({
  openingEntries: books.entries.filter((e) => e.isPosted).map((e) => e.name),
  openingDrafts: books.entries.filter((e) => !e.isPosted).map((e) => e.name),
  postedBefore: books.before,
});

export async function openingResult(
  fyo: Fyo,
  day: string,
  content: string,
  given: Given
) {
  const file = readOldFile(content, await chartOf(fyo), given.delimiter);
  checkFile(file, [dayAt(day, -1)], given);
  const books = await openingBooks(fyo, day);
  checkBooks(books, day);
  const isYearStart = await isFiscalYearStartOn(fyo, day);
  const c = compareOpening({
    file,
    pacioli: books.balances,
    moves: books.moves,
    decimals: companyDecimals(fyo),
    isYearStart,
  });
  const foreign = foreignOf(books, given.foreignBalances);
  const isForeignOff = foreign.compared.some(
    (f) => parseUnits(f.difference) !== ZERO
  );
  return {
    outcome: isForeignOff ? ('DOES_NOT_MATCH' as const) : c.outcome,
    result: {
      ...fileOut(file),
      differences: c.differences.map(lineOut),
      rounded: c.rounded.map(lineOut),
      columnsReversed: c.isReversed,
      lastYearsResultMoved: c.yearResult === null ? null : money(c.yearResult),
      bothSides: c.bothSides.map((b) => ({
        code: b.code,
        debit: money(b.debit),
        credit: money(b.credit),
      })),
      notClosed: c.notClosed,
      isYearStart,
      otherCodes: movesOut(c.moves),
      ...entriesOut(books),
      foreign,
    },
  };
}
export type OpeningResult = Awaited<ReturnType<typeof openingResult>>['result'];

function checkPeriod(books: PeriodBooks, from: string, to: string) {
  if (books.entries.length && !books.entries.some((e) => e.isPosted))
    throw refuse(
      'OPENING_NOT_POSTED',
      `The opening entry of ${from} (${books.entries
        .map((e) => e.name)
        .join(
          ', '
        )}) is still a draft, so every account would differ. Compare once it is approved and posted.`,
      { drafts: books.entries.map((e) => e.name) }
    );
  const isEmpty = books.accounts.every(
    (a) => a.opening === ZERO && a.debit === ZERO && a.credit === ZERO
  );
  if (isEmpty)
    throw refuse(
      'NOTHING_POSTED',
      `Nothing is posted in Pacioli up to ${to}. Imported entries are drafts until they are approved: compare once they are posted.`,
      { drafts: books.drafts.count }
    );
  checkMoves(books);
}

/** The old books' `from` to `to` beside the same days here. */
export async function periodResult(
  fyo: Fyo,
  from: string,
  to: string,
  content: string,
  given: Given,
  /** The old journal: what differs is then told voucher by voucher. */
  journal?: string
) {
  const file = readOldFile(content, await chartOf(fyo), given.delimiter);
  checkFile(file, [from, to], given);
  const books = await periodBooks(fyo, from, to);
  checkPeriod(books, from, to);
  const compared = comparePeriod({
    file,
    pacioli: books.accounts,
    moves: books.moves,
    rounding: books.rounding,
    isStart: books.isStart,
    decimals: companyDecimals(fyo),
  });
  const old =
    journal === undefined
      ? null
      : await readOldJournal(fyo, journal, given.delimiter, from, to);
  if (old && !old.vouchers.length)
    throw refuse(
      'NO_VOUCHERS',
      `The journal has no voucher from ${from} to ${to}${
        old.outside.length ? `, but ${old.outside.length} of other days` : ''
      }. Give the journal of this period, in the layout that import_journal reads.`
    );
  const causes =
    old &&
    findCauses({
      vouchers: old.vouchers,
      entries: books.posted,
      elsewhere: old.elsewhere,
      old: compared.turnover,
      codeOf: compared.codeOf,
      outside: old.outside,
      among: books.among,
      changes: [
        ...compared.together.map((g) => g.inOld),
        ...(compared.yearResult === null
          ? []
          : [[{ from: '4212', to: '4211', amount: compared.yearResult }]]),
      ],
    });
  const { period: c, byAccount }: OldRounding = causes
    ? withOldRounding(compared, causes, file)
    : { period: compared, byAccount: new Map() };
  // Where a longer comparison could show the rounding of the days before.
  const yearStart = await fiscalYearStartOn(fyo, from);
  const first =
    books.opensOn && books.opensOn > yearStart ? books.opensOn : yearStart;
  const isOfBefore = first < from && canBeOfEarlierDays(c, file);
  // The balances at its end, as those with which the next day opens.
  const foreign = foreignOf(
    await openingBooks(fyo, dayAt(to, 1)),
    given.foreignBalances
  );
  const isForeignOff = foreign.compared.some(
    (f) => parseUnits(f.difference) !== ZERO
  );
  return {
    outcome: isForeignOff ? ('DOES_NOT_MATCH' as const) : c.outcome,
    result: {
      ...fileOut(file),
      differences: c.differences.map(periodLineOut),
      rounded: c.rounded.map(periodLineOut),
      /** Every opening and closing agrees, apart from rounding. */
      balancesAgree: c.balancesAgree,
      /** What is left can be the old software's rounding before these days. */
      roundedBefore: isOfBefore ? { compareFrom: first } : null,
      columnsReversed: c.isReversed,
      bothSides: c.bothSides.map((b) => ({
        code: b.code,
        at: b.at,
        debit: money(b.debit),
        credit: money(b.credit),
      })),
      otherCodes: movesOut(c.moves),
      comparedTogether: c.together.map(togetherOut),
      lastYearsResultMoved: c.yearResult === null ? null : money(c.yearResult),
      closedOnlyInOldBooks: c.isClosedOnlyInOld,
      movedTwice: movesOut(c.movedTwice),
      ...entriesOut(books),
      /** Documents of these days that aren't posted: not compared. */
      draftDocuments: books.drafts,
      causes: old && causes && causesOut(old, causes, byAccount),
      foreign,
    },
  };
}
export type PeriodResult = Awaited<ReturnType<typeof periodResult>>['result'];
