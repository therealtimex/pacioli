/**
 * Pacioli core r117 (#100, agent-verify r159 S3-2; words-r117.md): nothing
 * that changes what a posted partnership close moved posts, or is
 * cancelled, dated on or before the last day of that closed year
 * (PARTNERS_YEAR_CLOSED).
 *
 * The close moves the year's result (income and expense) and the partners'
 * drawings into their capital by their shares. A document whose posting
 * has a line on an income or expense account, or on Partners' Capital or
 * Partners' Drawings, would change that after the close, so it is refused:
 * by account, whatever the document is (core-dev-2's condition on Q1). A
 * balance-sheet-only posting still posts. A Closing Entry is never refused
 * here: cancelling it is how the year reopens, and P2 has its own rules
 * for posting one.
 *
 * Asked at the core posting gate (models/posting/gate.ts) and, before
 * anyone approves, at request and at the owner's approve (agent-tools).
 * Kept apart from partnershipClose.ts so the gate's imports stay light.
 */
import type { Doc } from 'fyo/model/doc';
import type { Fyo } from 'fyo';
import {
  PARTNERS_CAPITAL,
  PARTNERS_DRAWINGS,
} from 'models/partnership/accounts';
import { postingAccountsOf } from 'models/posting/disabledAccounts';
import { fiscalYearStartOn } from 'models/fiscalYear';
import { ModelNameEnum } from 'models/types';

export const PARTNERS_YEAR_CLOSED = 'PARTNERS_YEAR_CLOSED';
export const PARTNER_CLOSE_ACCOUNTS = [PARTNERS_CAPITAL, PARTNERS_DRAWINGS];

/**
 * The year ends (sorted) of every posted partnership close dated on or
 * after `day`: a Closing Entry with a line on Partners' Capital or
 * Drawings. Empty if `day` is in no closed partnership year.
 */
export async function partnersClosedYears(
  fyo: Fyo,
  day: string
): Promise<string[]> {
  // core r120 (core-dev-2's r117 S4): this runs on every posting, so the
  // posted closes from `day` on come in one query and their partner lines in
  // a second. A stored date starts with its day, so `>= day` on it is the
  // same as on its first ten characters.
  const entries = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name', 'date'],
    filters: {
      entryType: 'Closing Entry',
      submitted: true,
      cancelled: false,
      date: ['>=', day],
    },
  })) as Record<string, unknown>[];
  if (!entries.length) return [];
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: ['parent'],
    filters: {
      parent: ['in', entries.map((e) => String(e.name))],
      account: ['in', PARTNER_CLOSE_ACCOUNTS],
    },
  })) as Record<string, unknown>[];
  const partners = new Set(rows.map((r) => String(r.parent)));
  const years = new Set<string>();
  for (const e of entries)
    if (partners.has(String(e.name))) years.add(String(e.date).slice(0, 10));
  return [...years].sort();
}

/**
 * core r122: whether `day` is before the first of `closedYears` (the year
 * ends from `day` on, sorted), its start read from the one fiscal-year
 * model (core2 r163), so a stated first year of another length starts
 * where its close took it from (yearEnd's fiscalYearEndingOn).
 */
export async function beforeClosedYearsOn(
  fyo: Fyo,
  day: string,
  closedYears: string[]
): Promise<boolean> {
  if (!closedYears.length) return false;
  return day < (await fiscalYearStartOn(fyo, closedYears[0]));
}

/**
 * The same for 12-month years only, without the company (core r120b:
 * the day after the year end, a year earlier). For pure callers that
 * aren't given the answer; the gate, request, approve and the draft
 * tools pass `beforeClosedYearsOn`'s.
 */
export function beforeClosedYears(day: string, closedYears: string[]): boolean {
  if (!closedYears.length) return false;
  const [y, m, d] = closedYears[0].split('-').map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
  const start = `${Number(next.slice(0, 4)) - 1}${next.slice(4)}`;
  return day < start;
}

const list = (xs: string[]) =>
  xs.length <= 1
    ? xs.join('')
    : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;

export type PartnersYearClosed = {
  date: string;
  closedYears: string[];
  /** The words, without the closing "Nothing was …" sentence. */
  words: string;
};

/**
 * Whether posting (`submit`) or reversing (`cancel`) `doc`, dated `date`,
 * would change what a posted partnership close moved: null if not. The
 * words name the document by its type and name ("Journal Entry JV-1042",
 * Product/UX Q3).
 */
export async function partnersYearClosedFor(
  doc: Doc,
  action: 'submit' | 'cancel',
  date: string | null
): Promise<PartnersYearClosed | null> {
  if (!date) return null;
  if (
    doc.schemaName === ModelNameEnum.JournalEntry &&
    doc.entryType === 'Closing Entry'
  )
    return null;
  const day = date.slice(0, 10);
  const closedYears = await partnersClosedYears(doc.fyo, day);
  if (!closedYears.length) return null;
  if (!(await movesWhatTheCloseMoved(doc))) return null;
  const label = `${doc.schema?.label ?? doc.schemaName} ${String(doc.name)}`;
  return {
    date: day,
    closedYears,
    words: partnersYearClosedWords(
      label,
      day,
      closedYears,
      action,
      await beforeClosedYearsOn(doc.fyo, day, closedYears)
    ),
  };
}

/** A posting line on income, expense, Partners' Capital or Drawings. */
async function movesWhatTheCloseMoved(doc: Doc): Promise<boolean> {
  const accounts = await postingAccountsOf(doc);
  if (!accounts.length) return false;
  if (accounts.some((a) => PARTNER_CLOSE_ACCOUNTS.includes(a))) return true;
  const rows = (await doc.fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'rootType'],
    filters: { name: ['in', accounts] },
  })) as { name: string; rootType?: unknown }[];
  return rows.some((r) => r.rootType === 'Income' || r.rootType === 'Expense');
}

export function partnersYearClosedWords(
  label: string,
  date: string,
  closedYears: string[],
  action: 'submit' | 'cancel',
  before = beforeClosedYears(date, closedYears)
): string {
  // Product/UX on words-r117 (S3-1): the way that keeps the books true comes
  // first; re-dating only when the date is the mistake, and never for a
  // cancel.
  const one = closedYears.length === 1;
  if (before) return beforeWords(label, date, closedYears, action);
  const cancelCloses = one
    ? 'cancels the close'
    : 'cancels those closes, the latest first';
  // core r121 (Product/UX r120 S4): several years close again the earliest
  // first; closing a year after a later one is closed is refused again.
  const closeAgain = one
    ? 'closes the year again'
    : 'closes the years again, the earliest first';
  const head = one
    ? `${label} is dated ${date}, in the year to ${closedYears[0]}, which is closed. Its close moved the year's result`
    : `${label} is dated ${date}, and the years to ${list(
        closedYears
      )} are closed. Their closes moved each year's result`;
  const moved = ` and the partners' drawings into their capital by their shares, `;
  return action === 'submit'
    ? `${head}${moved}and this entry would change them afterwards, so it can't be posted. If it belongs to that year, an approver ${cancelCloses}, approves this entry, then ${closeAgain}. If its date is wrong, date it correctly and ask for approval again.`
    : `${head}${moved}and cancelling this would change them afterwards, so it can't be cancelled. An approver ${cancelCloses}, cancels this, then ${closeAgain}.`;
}

/**
 * core r120 (Product/UX words-r120): a date before the closed year. A close
 * takes only its year's movement, so the entry changes the partners'
 * capital that year started with; a wrong date is the likely case, so its
 * branch comes first.
 */
function beforeWords(
  label: string,
  date: string,
  closedYears: string[],
  action: 'submit' | 'cancel'
): string {
  const one = closedYears.length === 1;
  const head = one
    ? `${label} is dated ${date}, before the closed year to ${closedYears[0]}, and`
    : `${label} is dated ${date}, before the closed years to ${list(
        closedYears
      )}, and`;
  const capital = one
    ? `the partners' capital that year started with`
    : `the partners' capital those years started with`;
  const cancelCloses = one
    ? 'cancels the close'
    : 'cancels those closes, the latest first';
  const closeAgain = one
    ? 'closes the year again'
    : 'closes the years again, the earliest first';
  if (action === 'cancel')
    return `${head} cancelling it would change ${capital}, so it can't be cancelled. An approver ${cancelCloses}, cancels this, then ${closeAgain}.`;
  const closeThat = one
    ? `closes the year to ${closedYears[0]} again`
    : closeAgain;
  return `${head} it would change ${capital}, so it can't be posted. If its date is wrong, date it correctly and ask for approval again. If it's right, an approver ${cancelCloses}, approves this entry, closes the year it falls in, then ${closeThat}.`;
}
