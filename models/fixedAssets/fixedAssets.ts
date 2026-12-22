/**
 * Pacioli (#37): fixed assets and their depreciation.
 *
 * An asset (schema FixedAsset) is a register entry: cost, the date it was
 * put in service, residual value, useful life in months, the straight-line
 * method, and its three accounts (asset, accumulated depreciation,
 * depreciation expense; TT133 211x / 214x / 642x, the Standard chart's
 * fixed asset accounts / Accumulated Depreciation / Depreciation). The
 * register never posts: it drafts what is due, for approval.
 *
 * **The schedule.** Depreciation to a date is cumulative and rounded once:
 * round(depreciable × min(elapsed, life) / life), depreciable = cost −
 * residual, to the company currency's minor unit. A month's amount is the
 * difference of two cumulatives, so rounding never drifts and the last
 * month takes exactly the rest.
 * - **The first month** follows the region (`firstMonthRule`, set from the
 *   company's country when the asset is made):
 *   - `Daily` (Vietnam: by the day the asset is put in use, TT45/2013 Art.
 *     13, to confirm against the text): the first month counts its days
 *     from the in-service date, (days in use) / (days in the month); so
 *     the schedule ends with the rest of a month after `life` months.
 *   - `Next Month` (elsewhere): whole months from the month after the
 *     in-service date, or from that month when it is the 1st. A month
 *     counts once it has ended (a disposal mid-month adds nothing for it).
 *
 * **What has been booked** is read from journal lines that name the asset
 * (`JournalEntryAccount.fixedAsset`, signed in the content when set):
 * - depreciation booked = its lines on the depreciation expense account
 *   (debit − credit), posted or in a draft not cancelled;
 * - accumulated depreciation = its posted lines on the accumulated
 *   account (credit − debit);
 * - disposed = a posted line crediting its asset account.
 *
 * **The monthly draft** (draftMonthlyDepreciation) is due = depreciation to
 * the month's end − what is booked for the asset up to then (drafts
 * included), so running it twice drafts nothing new. When depreciation is
 * dated later, only what those entries leave room for is drafted (task
 * fa5, #250: depreciationDue), and an asset they already cover is named
 * (`coveredLater`), as is one whose disposal is drafted by the month's end
 * (`disposalDrafts`). Refused for the whole month when an asset still
 * needs depreciation before a posted disposal. One journal entry, type
 * Depreciation Entry, dated the month's end, two lines per asset.
 *
 * **An asset brought in part-way** (r6: one whose history was booked
 * before it was registered, e.g. by hand): `openingDate` (a month's last
 * day), `openingAccumulatedDepreciation` as at that date, and
 * `remainingLifeMonths` from then. Nothing is posted for the opening: the
 * history is in the ledger already. From the opening date the schedule is
 * opening + round((cost − residual − opening) × min(elapsed, remaining) /
 * remaining), elapsed counted by the first-month rule from the day after
 * the opening date (whole months, and under `Daily` the days of a last
 * partial month); before it, the asset is not in the register and nothing
 * is due. What is booked starts at the opening, and so does the
 * accumulated depreciation, so the register ties from the opening date.
 *
 * **Disposal** (draftDisposal) drafts one entry dated the disposal date:
 * the depreciation still due to that date, then the asset's removal: its
 * accumulated depreciation debited, its cost credited, the proceeds
 * debited to the account they came into, and the gain (credited) or the
 * loss (debited). Refused while a depreciation draft for it is pending,
 * when depreciation dated after the disposal is posted, or when it is
 * already disposed.
 */
import { indivisibleDisposalChecks } from 'models/cooperative/indivisible';
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import { ValidationError } from 'fyo/utils/errors';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { balanceWithBookStart } from 'models/openings/bookStart';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { getCurrencyMinorUnit, roundHalfAwayFromZero } from 'utils/currency';
import {
  parseCalendarDate,
  storedCalendarDate,
  toCalendarDate,
} from 'utils/dates';
import { RemarkLanguage, remarkMonth, remarkPair } from 'utils/remarks';
import { REMARK_WORDS } from 'utils/remarkWords';
import {
  AccountReconciliation,
  ReconciliationState,
  Words,
  accumulatedReconciliation,
  assetLineWords,
  assetReconciliation,
  LapsedEntry,
  lapsedEntry,
} from './reconciliation';
import {
  coveredLaterWords,
  disposalDraftedWords,
  disposedLaterWords,
  partlyLaterWords,
} from './laterDepreciationWords';
import {
  UnregisteredAccount,
  laterAssetWords,
  unregisteredAccounts,
} from './unregistered';
import {
  ActiveMatch,
  LapsedMatch,
  MatchBook,
  allocationsOf,
  lapsedOf,
  matchBook,
} from './matches';

export class FixedAssetError extends ValidationError {
  code: string;
  /** Task fa5: every asset the month's drafting is refused for. */
  disposedLater?: DisposedLater[];
  words?: Words;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'FixedAssetError';
    this.code = code;
  }
}

export type FirstMonthRule = 'Daily' | 'Next Month';

export interface FixedAssetRow {
  name: string;
  assetName: string;
  inServiceDate: string;
  cost: Money;
  residualValue: Money;
  usefulLifeMonths: number;
  firstMonthRule: FirstMonthRule;
  assetAccount: string;
  accumulatedDepreciationAccount: string;
  depreciationExpenseAccount: string;
  /** Brought in part-way: the month end its opening is as at, else null. */
  openingDate: string | null;
  /** Accumulated depreciation as at the opening date (0 when not opened). */
  openingAccumulated: Money;
  /** Remaining useful life from the opening date, in months. */
  remainingLifeMonths: number;
  /** #113 C3 (Vietnam): a cooperative's indivisible asset, and its source. */
  indivisible?: boolean;
  fundingSource?: string | null;
}

/** The region's first-month rule: by day in Vietnam, else next month. */
export function defaultFirstMonthRule(fyo: Fyo): FirstMonthRule {
  return isVietnamCompany(fyo) ? 'Daily' : 'Next Month';
}

const companyDecimals = (fyo: Fyo) =>
  getCurrencyMinorUnit(
    (fyo.singles.SystemSettings?.currency as string) || 'USD'
  )?.decimals ?? 2;

const ymd = (d: string) => d.split('-').map(Number) as [number, number, number];
const daysIn = (y: number, m: number) =>
  new Date(Date.UTC(y, m, 0)).getUTCDate();
const monthIndex = (y: number, m: number) => y * 12 + (m - 1);

/** True when `date` (YYYY-MM-DD) is its month's last day. */
export function isMonthEnd(date: string): boolean {
  const [y, m, d] = ymd(date);
  return d === daysIn(y, m);
}

/** The last day of a month given as YYYY-MM. */
export function monthEnd(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return `${month}-${String(daysIn(y, m)).padStart(2, '0')}`;
}

/** Months of use from the in-service date through `date`, by the rule. */
export function elapsedMonths(
  rule: FirstMonthRule,
  inServiceDate: string,
  date: string
): number {
  if (date < inServiceDate) {
    return 0;
  }
  const [sy, sm, sd] = ymd(inServiceDate);
  const [ty, tm, td] = ymd(date);
  const sIdx = monthIndex(sy, sm);
  const tIdx = monthIndex(ty, tm);
  if (rule === 'Daily') {
    if (sIdx === tIdx) {
      return (td - sd + 1) / daysIn(sy, sm);
    }
    const first = (daysIn(sy, sm) - sd + 1) / daysIn(sy, sm);
    const last = td / daysIn(ty, tm);
    return first + (tIdx - sIdx - 1) + last;
  }
  const startIdx = sd === 1 ? sIdx : sIdx + 1;
  const lastCounted = isMonthEnd(date) ? tIdx : tIdx - 1;
  return Math.max(0, lastCounted - startIdx + 1);
}

/**
 * Task fa1 (#246): whether the asset can have depreciation of its own dated
 * `t`: after its opening date when brought in part-way, else on or after its
 * in-service date. Conservative, and the same start the journal rules use: a
 * line naming it is accepted from that date, even inside a `Next Month`
 * first month (verifier v1 S1).
 */
export function assetLiveAt(
  a: Pick<FixedAssetRow, 'inServiceDate' | 'openingDate'>
): (t: string) => boolean {
  return (t) => (a.openingDate ? t > a.openingDate : t >= a.inServiceDate);
}

/** The day after a YYYY-MM-DD date. */
function dayAfter(date: string): string {
  const [y, m, d] = ymd(date);
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  return next.toISOString().slice(0, 10);
}

/**
 * Depreciation from the in-service date through `date`, rounded once; for
 * an asset brought in part-way, the opening plus the rest from the opening
 * date (see the header).
 */
export function cumulativeDepreciation(
  fyo: Fyo,
  asset: Pick<
    FixedAssetRow,
    | 'cost'
    | 'residualValue'
    | 'usefulLifeMonths'
    | 'firstMonthRule'
    | 'inServiceDate'
  > &
    Partial<
      Pick<
        FixedAssetRow,
        'openingDate' | 'openingAccumulated' | 'remainingLifeMonths'
      >
    >,
  date: string
): Money {
  const depreciable = asset.cost.sub(asset.residualValue);
  if (asset.openingDate) {
    const opening = asset.openingAccumulated ?? fyo.pesa(0);
    const rest = depreciable.sub(opening);
    const remaining = asset.remainingLifeMonths ?? 0;
    if (date <= asset.openingDate || !rest.isPositive()) {
      return opening;
    }
    const elapsed = Math.min(
      elapsedMonths(asset.firstMonthRule, dayAfter(asset.openingDate), date),
      remaining
    );
    if (remaining <= 0 || elapsed >= remaining) {
      return depreciable;
    }
    if (elapsed <= 0) {
      return opening;
    }
    return opening.add(
      roundHalfAwayFromZero(
        rest.mul(String(elapsed)).div(String(remaining)),
        companyDecimals(fyo)
      )
    );
  }
  const life = asset.usefulLifeMonths;
  const elapsed = Math.min(
    elapsedMonths(asset.firstMonthRule, asset.inServiceDate, date),
    life
  );
  if (elapsed <= 0 || depreciable.lte(0)) {
    return fyo.pesa(0);
  }
  if (elapsed >= life) {
    return depreciable;
  }
  return roundHalfAwayFromZero(
    depreciable.mul(String(elapsed)).div(String(life)),
    companyDecimals(fyo)
  );
}

const money = (fyo: Fyo, v: unknown) =>
  fyo.pesa(v === null || v === undefined || v === '' ? 0 : String(v));

/** Every asset, in code order. */
export async function fixedAssets(fyo: Fyo): Promise<FixedAssetRow[]> {
  const coop = !!fyo.getField(ModelNameEnum.FixedAsset, 'indivisible');
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.FixedAsset, {
    fields: [
      'name',
      'assetName',
      'inServiceDate',
      'cost',
      'residualValue',
      'usefulLifeMonths',
      'firstMonthRule',
      'assetAccount',
      'accumulatedDepreciationAccount',
      'depreciationExpenseAccount',
      'openingDate',
      'openingAccumulatedDepreciation',
      'remainingLifeMonths',
      ...(coop ? ['indivisible', 'fundingSource'] : []),
    ],
  })) as Record<string, unknown>[];
  return rows
    .map((r) => ({
      name: String(r.name),
      assetName: String(r.assetName ?? ''),
      inServiceDate: toCalendarDate(r.inServiceDate as string) ?? '',
      cost: money(fyo, r.cost),
      residualValue: money(fyo, r.residualValue),
      usefulLifeMonths: Number(r.usefulLifeMonths ?? 0),
      firstMonthRule: (r.firstMonthRule as FirstMonthRule) || 'Next Month',
      assetAccount: String(r.assetAccount),
      accumulatedDepreciationAccount: String(r.accumulatedDepreciationAccount),
      depreciationExpenseAccount: String(r.depreciationExpenseAccount),
      openingDate: r.openingDate
        ? toCalendarDate(r.openingDate as string) ?? null
        : null,
      openingAccumulated: money(fyo, r.openingAccumulatedDepreciation),
      remainingLifeMonths: Number(r.remainingLifeMonths ?? 0),
      ...(coop && r.indivisible
        ? {
            indivisible: true,
            fundingSource: (r.fundingSource as string) || null,
          }
        : {}),
    }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

export interface AssetLine {
  entry: string;
  date: string;
  submitted: boolean;
  entryType: string;
  account: string;
  debit: Money;
  credit: Money;
}

/** Journal lines naming the asset, in entries not cancelled. */
export async function linesOf(fyo: Fyo, asset: string): Promise<AssetLine[]> {
  const lines = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: ['parent', 'account', 'debit', 'credit'],
    filters: { fixedAsset: asset },
  })) as Record<string, unknown>[];
  if (!lines.length) {
    return [];
  }
  const entries = new Map(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
        fields: ['name', 'date', 'submitted', 'cancelled', 'entryType'],
        filters: {
          name: ['in', [...new Set(lines.map((l) => String(l.parent)))]],
        },
      })) as Record<string, unknown>[]
    )
      .filter((e) => !e.cancelled)
      .map((e) => [String(e.name), e])
  );
  return lines
    .filter((l) => entries.has(String(l.parent)))
    .map((l) => {
      const e = entries.get(String(l.parent))!;
      return {
        entry: String(l.parent),
        date: storedCalendarDate(e.date as string) ?? '',
        submitted: Boolean(e.submitted),
        entryType: String(e.entryType ?? ''),
        account: String(l.account),
        debit: money(fyo, l.debit),
        credit: money(fyo, l.credit),
      };
    });
}

export interface AssetState {
  /**
   * Depreciation booked, posted and drafted (expense account, debit −
   * credit), with the opening of an asset brought in part-way.
   */
  booked: Money;
  /** Of which in drafts. */
  drafted: Money;
  draftEntries: string[];
  /**
   * Task fa2 (#246 round 2, core reading B1): every open draft (not
   * posted, not cancelled) with a line naming the asset, whatever the
   * account: `draftEntries` and, for example, a disposal draft with no
   * catch-up line. A person's match waits for these; `draftEntries` alone
   * still gates the disposal and depreciation tools.
   */
  pendingEntries: string[];
  /**
   * Accumulated depreciation posted to `asOf` (credit − debit), with the
   * opening when `asOf` is on or after the opening date.
   */
  accumulated: Money;
  /** The posted entry that disposed of it on or before `asOf`, if any. */
  disposal: { entry: string; date: string } | null;
  /** The latest date of posted depreciation. */
  lastDepreciationDate: string | null;
  /**
   * Task fa2 (#246 round 2): where `booked` and `accumulated` come from:
   * the opening, lines naming the asset, and a person's valid matches.
   */
  bookedBy: AmountSources;
  accumulatedBy: AmountSources;
  /** Its valid matches (dated on or before asOf for accumulated). */
  matches: { match: ActiveMatch; amount: Money }[];
  /** Its lapsed matches: counted nowhere, listed until taken back. */
  lapsedMatches: LapsedMatch[];
}

export interface AmountSources {
  opening: Money;
  linked: Money;
  matched: Money;
}

/** Task fa2: every match, valid or lapsed, as the books are now. */
export async function assetMatchBook(fyo: Fyo): Promise<MatchBook> {
  return matchBook(fyo, () => fixedAssets(fyo));
}

/**
 * What has been booked for an asset, as at `asOf`. Task fa2: a person's
 * valid match counts as a posted line naming the asset on its accumulated
 * account, dated the entry's date (matches.ts); `book` is read when not
 * given.
 */
export async function assetState(
  fyo: Fyo,
  asset: FixedAssetRow,
  asOf = '9999-12-31',
  book?: MatchBook
): Promise<AssetState> {
  const zero = fyo.pesa(0);
  const opened = Boolean(asset.openingDate);
  let booked = opened ? asset.openingAccumulated : zero;
  let drafted = zero;
  let accumulated =
    opened && asset.openingDate! <= asOf ? asset.openingAccumulated : zero;
  const bookedBy: AmountSources = {
    opening: booked,
    linked: zero,
    matched: zero,
  };
  const accumulatedBy: AmountSources = {
    opening: accumulated,
    linked: zero,
    matched: zero,
  };
  const draftEntries = new Set<string>();
  const pendingEntries = new Set<string>();
  let disposal: AssetState['disposal'] = null;
  let lastDepreciationDate: string | null = null;
  for (const l of await linesOf(fyo, asset.name)) {
    if (!l.submitted) pendingEntries.add(l.entry);
    if (l.account === asset.depreciationExpenseAccount) {
      const amount = l.debit.sub(l.credit);
      booked = booked.add(amount);
      bookedBy.linked = bookedBy.linked.add(amount);
      if (!l.submitted) {
        drafted = drafted.add(amount);
        draftEntries.add(l.entry);
      } else if (!lastDepreciationDate || l.date > lastDepreciationDate) {
        lastDepreciationDate = l.date;
      }
    }
    if (!l.submitted || l.date > asOf) {
      continue;
    }
    if (l.account === asset.accumulatedDepreciationAccount) {
      accumulated = accumulated.add(l.credit.sub(l.debit));
      accumulatedBy.linked = accumulatedBy.linked.add(l.credit.sub(l.debit));
    }
    if (l.account === asset.assetAccount && l.credit.isPositive()) {
      disposal = { entry: l.entry, date: l.date };
    }
  }
  const matches = book ?? (await assetMatchBook(fyo));
  const mine = allocationsOf(matches, asset.name);
  for (const { match, amount } of mine) {
    booked = booked.add(amount);
    bookedBy.matched = bookedBy.matched.add(amount);
    if (!lastDepreciationDate || match.entryDate > lastDepreciationDate) {
      lastDepreciationDate = match.entryDate;
    }
    if (match.entryDate <= asOf) {
      accumulated = accumulated.add(amount);
      accumulatedBy.matched = accumulatedBy.matched.add(amount);
    }
  }
  return {
    booked,
    drafted,
    draftEntries: [...draftEntries].sort(),
    pendingEntries: [...pendingEntries].sort(),
    accumulated,
    disposal,
    lastDepreciationDate,
    bookedBy,
    accumulatedBy,
    matches: mine,
    lapsedMatches: lapsedOf(matches, asset.name),
  };
}

/** Why drafting gives an asset nothing for a month, whatever is booked. */
export type DepreciationSkip =
  | { reason: 'notInService'; inServiceDate: string }
  | { reason: 'openingCovers'; openingDate: string }
  | { reason: 'disposed'; disposal: { entry: string; date: string } }
  /** Its disposal is drafted: that draft books its depreciation. */
  | { reason: 'disposalDrafted'; disposal: { entry: string; date: string } };

/** Depreciation of an asset dated after a month's end (task fa5). */
export interface LaterDepreciation {
  entry: string;
  date: string;
  /** The entry's net for the asset (expense, debit − credit); never 0. */
  amount: Money;
  submitted: boolean;
  /** A person's valid match of an entry naming no asset. */
  match: boolean;
}

export interface DepreciationDue {
  /** Set: the asset takes nothing this month, and the figures are 0. */
  skip: DepreciationSkip | null;
  /** Depreciation to the date, by the schedule. */
  schedule: Money;
  /** Booked or drafted for it, dated on or before the date. */
  booked: Money;
  /** schedule − booked: what is due by the month's own date. */
  due: Money;
  /**
   * What can still be booked in the month without passing the schedule at
   * the end of any later month that holds depreciation: `due`, or less
   * when a later entry caught up some of it (≤ 0: the month needs nothing).
   */
  missing: Money;
  /** By date, then entry, then the match last; given with a skip too. */
  later: LaterDepreciation[];
  /** The first disposal dated after the date, posted or a draft. */
  laterDisposal: { entry: string; date: string; submitted: boolean } | null;
  /**
   * The first posted one: an asset can have a disposal draft dated before
   * it, which must not hide that the asset is disposed of.
   */
  laterPostedDisposal: { entry: string; date: string } | null;
}

function skipOf(
  asset: FixedAssetRow,
  date: string,
  disposed: DepreciationDue['laterDisposal']
): DepreciationSkip | null {
  if (asset.inServiceDate > date)
    return { reason: 'notInService', inServiceDate: asset.inServiceDate };
  if (asset.openingDate && asset.openingDate >= date)
    return { reason: 'openingCovers', openingDate: asset.openingDate };
  if (disposed)
    return {
      reason: disposed.submitted ? 'disposed' : 'disposalDrafted',
      disposal: { entry: disposed.entry, date: disposed.date },
    };
  return null;
}

/**
 * Task fa5 (#250): what an asset still needs in the month ending `date`.
 *
 * `due` counts only what is dated up to `date`. Entries dated later may
 * hold their own months (then the month still needs `due`) or a catch-up
 * that includes this one (then booking `due` would book it twice). The
 * schedule tells them apart: at the end of each later month holding an
 * entry, the schedule less everything booked by then is the room left.
 * Between those months the room only grows, so the least of them and `due`
 * is what the month can still take: `missing`.
 *
 * A month's end, not the entry's own date, as a month is charged whole
 * (an April entry dated the 15th is April's). From a later disposal on,
 * posted or a draft, the schedule is held at the disposal's date while
 * entries are still counted to the month's end, those after it included
 * (core-dev's condition C1).
 *
 * This relies on a schedule that never goes down as the date moves on
 * (cumulativeDepreciation); one that could would break the rule.
 *
 * `except`: an entry to leave out (a draft compared with the rest).
 */
export async function depreciationDue(
  fyo: Fyo,
  asset: FixedAssetRow,
  date: string,
  book: MatchBook,
  except?: string
): Promise<DepreciationDue> {
  const zero = fyo.pesa(0);
  const lines = (await linesOf(fyo, asset.name)).filter(
    (l) => l.entry !== except
  );
  let disposed: DepreciationDue['laterDisposal'] = null;
  let laterDisposal: DepreciationDue['laterDisposal'] = null;
  let laterPostedDisposal: DepreciationDue['laterPostedDisposal'] = null;
  const byEntry = new Map<string, LaterDepreciation>();
  for (const l of lines) {
    if (l.account === asset.assetAccount && l.credit.isPositive()) {
      const found = { entry: l.entry, date: l.date, submitted: l.submitted };
      if (l.date > date) {
        if (!laterDisposal || l.date < laterDisposal.date)
          laterDisposal = found;
        if (
          l.submitted &&
          (!laterPostedDisposal || l.date < laterPostedDisposal.date)
        )
          laterPostedDisposal = { entry: l.entry, date: l.date };
      } else if (!disposed || (l.submitted && !disposed.submitted)) {
        // A posted disposal before a drafted one.
        disposed = found;
      }
    }
    if (l.account !== asset.depreciationExpenseAccount) continue;
    const e = byEntry.get(l.entry) ?? {
      entry: l.entry,
      date: l.date,
      amount: zero,
      submitted: l.submitted,
      match: false,
    };
    e.amount = e.amount.add(l.debit).sub(l.credit);
    byEntry.set(l.entry, e);
  }
  const all: LaterDepreciation[] = [
    ...byEntry.values(),
    ...allocationsOf(book, asset.name).map(({ match, amount }) => ({
      entry: match.entry,
      date: match.entryDate,
      amount,
      submitted: true,
      match: true,
    })),
  ].filter((e) => !e.amount.isZero());

  const later = all
    .filter((e) => e.date > date)
    .sort(
      (x, y) =>
        x.date.localeCompare(y.date) ||
        x.entry.localeCompare(y.entry) ||
        Number(x.match) - Number(y.match)
    );
  const skip = skipOf(asset, date, disposed);
  if (skip)
    return {
      skip,
      schedule: zero,
      booked: zero,
      due: zero,
      missing: zero,
      later,
      laterDisposal,
      laterPostedDisposal,
    };

  const opening = asset.openingDate ? asset.openingAccumulated : zero;
  const bookedTo = (t: string) =>
    all.reduce((sum, e) => (e.date <= t ? sum.add(e.amount) : sum), opening);
  const schedule = cumulativeDepreciation(fyo, asset, date);
  const booked = bookedTo(date);
  const due = schedule.sub(booked);
  let missing = due;
  for (const end of new Set(later.map((e) => monthEnd(e.date.slice(0, 7))))) {
    const stops =
      laterDisposal && laterDisposal.date < end ? laterDisposal.date : end;
    const room = cumulativeDepreciation(fyo, asset, stops).sub(bookedTo(end));
    if (room.lt(missing)) missing = room;
  }
  return {
    skip: null,
    schedule,
    booked,
    due,
    missing,
    later,
    laterDisposal,
    laterPostedDisposal,
  };
}

export interface DepreciationLine {
  asset: string;
  assetName: string;
  amount: Money;
  /** Depreciation to the date, by the schedule. */
  toDate: Money;
  /** Booked or drafted for it to the date. */
  booked: Money;
  /**
   * Task fa5: set when entries dated later hold part of what is due
   * (toDate − booked); `amount` is the rest.
   */
  partly?: { due: Money; later: LaterDepreciation[]; words: Words };
}

/** Task fa5: due by its own date, held by entries dated later. */
export interface CoveredLater {
  asset: string;
  assetName: string;
  due: Money;
  /** How far those entries go above the schedule (0 when they don't). */
  over: Money;
  later: LaterDepreciation[];
  words: Words;
}

/** Task fa5: left out, as its disposal is drafted by the month's end. */
export interface DisposalDrafted {
  asset: string;
  assetName: string;
  disposal: { entry: string; date: string };
  words: Words;
}

/** Task fa5: missing depreciation before a disposal already posted. */
export interface DisposedLater {
  asset: string;
  assetName: string;
  missing: Money;
  disposal: { entry: string; date: string };
}

export interface MonthlyDepreciation {
  month: string;
  date: string;
  lines: DepreciationLine[];
  coveredLater: CoveredLater[];
  disposalDrafts: DisposalDrafted[];
  /** The draft made, or null when nothing is due. */
  journalEntry: string | null;
}

/**
 * Drafts the month's depreciation for every asset in service and not
 * disposed, as one Depreciation Entry dated the month's end. Null when
 * nothing is due (e.g. the month was drafted or posted already). Never
 * leaves an asset out silently, and nothing is drafted when it refuses
 * (task fa5, #250; see the header).
 */
export async function draftMonthlyDepreciation(
  fyo: Fyo,
  month: string
): Promise<MonthlyDepreciation> {
  if (!/^\d{4}-\d{2}$/.test(month)) {
    throw new FixedAssetError(
      'VALIDATION_ERROR',
      `month "${month}" is not YYYY-MM`
    );
  }
  const date = monthEnd(month);
  const lines: DepreciationLine[] = [];
  const coveredLater: CoveredLater[] = [];
  const disposalDrafts: DisposalDrafted[] = [];
  const disposedLater: DisposedLater[] = [];
  const book = await assetMatchBook(fyo);
  const registered = await fixedAssets(fyo);
  for (const asset of registered) {
    const { name, assetName } = asset;
    const d = await depreciationDue(fyo, asset, date, book);
    if (d.skip) {
      if (d.skip.reason === 'disposalDrafted') {
        const { disposal } = d.skip;
        disposalDrafts.push({
          asset: name,
          assetName,
          disposal,
          words: disposalDraftedWords(name, month, disposal),
        });
      }
      continue;
    }
    if (!d.due.isPositive()) continue;
    if (!d.missing.isPositive()) {
      coveredLater.push({
        asset: name,
        assetName,
        due: d.due,
        over: d.missing.neg(),
        later: d.later,
        words: coveredLaterWords(fyo, name, month, d),
      });
      continue;
    }
    if (d.laterPostedDisposal) {
      disposedLater.push({
        asset: name,
        assetName,
        missing: d.missing,
        disposal: d.laterPostedDisposal,
      });
      continue;
    }
    lines.push({
      asset: name,
      assetName,
      amount: d.missing,
      toDate: d.schedule,
      booked: d.booked,
      ...(d.missing.lt(d.due)
        ? {
            partly: {
              due: d.due,
              later: d.later,
              words: partlyLaterWords(fyo, name, date, d),
            },
          }
        : {}),
    });
  }
  if (disposedLater.length) {
    // The whole month: a draft without these assets would look complete.
    const words = disposedLaterWords(fyo, month, disposedLater);
    const refusal = new FixedAssetError(
      'DEPRECIATION_BEFORE_DISPOSAL',
      words.en
    );
    refusal.disposedLater = disposedLater;
    refusal.words = words;
    throw refusal;
  }
  const leftOut = { coveredLater, disposalDrafts };
  if (!lines.length) {
    return { month, date, lines, ...leftOut, journalEntry: null };
  }

  const assets = new Map(registered.map((a) => [a.name, a]));
  const rows: DocValueMap[] = [];
  for (const l of lines) {
    const a = assets.get(l.asset)!;
    rows.push(
      {
        account: a.depreciationExpenseAccount,
        debit: l.amount,
        credit: fyo.pesa(0),
        fixedAsset: a.name,
      },
      {
        account: a.accumulatedDepreciationAccount,
        debit: fyo.pesa(0),
        credit: l.amount,
        fixedAsset: a.name,
      }
    );
  }
  const entry = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Depreciation Entry',
    date: parseCalendarDate(date),
    // Task lr1: the remark in the company's language; en1: and its English
    // copy.
    ...remarkPair(fyo, (language) =>
      language === 'en'
        ? `Depreciation for ${month} (${lines.length} asset${
            lines.length === 1 ? '' : 's'
          })`
        : REMARK_WORDS.depreciation[language](
            remarkMonth(language, month),
            lines.length
          )
    ),
    accounts: rows,
  } as DocValueMap);
  await entry.sync();
  return { month, date, lines, ...leftOut, journalEntry: entry.name! };
}

export interface DisposalInput {
  asset: string;
  date: string;
  /** Sale proceeds (0 for a write-off). */
  proceeds: Money;
  /** The account the proceeds came into (required when proceeds > 0). */
  proceedsAccount?: string;
  gainAccount: string;
  lossAccount: string;
}

export interface DisposalDraft {
  journalEntry: string;
  cost: Money;
  /** Depreciation still due to the disposal date, drafted with it. */
  depreciationToDate: Money;
  accumulated: Money;
  netBookValue: Money;
  proceeds: Money;
  /** Positive a gain, negative a loss. */
  gain: Money;
  /** #113 C3: what to check before approving it (an indivisible asset). */
  checks: string[];
}

/**
 * The remark Pacioli writes on a disposal's entry. The accounting books
 * (S09-DNN's "Lý do giảm") show an entry's remark only when the company
 * wrote its own in place of this one.
 */
export function disposalRemark(
  asset: {
    name: string;
    assetName: string;
  },
  language: RemarkLanguage = 'en'
): string {
  // Task lr1: in the company's language.
  if (language !== 'en')
    return REMARK_WORDS.disposal[language](asset.name, asset.assetName);
  return `Disposal of ${asset.name} (${asset.assetName})`;
}

/** Drafts the disposal of an asset (see the header). */
export async function draftDisposal(
  fyo: Fyo,
  input: DisposalInput
): Promise<DisposalDraft> {
  const asset = (await fixedAssets(fyo)).find((a) => a.name === input.asset);
  if (!asset) {
    throw new FixedAssetError(
      'NOT_FOUND',
      `Fixed asset "${input.asset}" does not exist`
    );
  }
  const date = input.date;
  if (date < asset.inServiceDate) {
    throw new FixedAssetError(
      'VALIDATION_ERROR',
      `${asset.name} was put in service on ${asset.inServiceDate}; it cannot be disposed of on ${date}`
    );
  }
  if (asset.openingDate && date < asset.openingDate) {
    throw new FixedAssetError(
      'VALIDATION_ERROR',
      `${asset.name} was brought in as at ${asset.openingDate}; a disposal before that is in the history, not the register`
    );
  }
  const state = await assetState(fyo, asset);
  if (state.disposal) {
    throw new FixedAssetError(
      'ASSET_DISPOSED',
      `${asset.name} was disposed of on ${state.disposal.date} (${state.disposal.entry})`
    );
  }
  if (state.draftEntries.length) {
    throw new FixedAssetError(
      'DEPRECIATION_DRAFT_PENDING',
      `${
        asset.name
      } has depreciation in a draft not posted (${state.draftEntries.join(
        ', '
      )}): post or discard it first, so its accumulated depreciation is known`
    );
  }
  if (state.lastDepreciationDate && state.lastDepreciationDate > date) {
    throw new FixedAssetError(
      'DEPRECIATION_AFTER_DISPOSAL',
      `${asset.name} has depreciation posted on ${state.lastDepreciationDate}, after the disposal date ${date}: cancel it first`
    );
  }
  if (input.proceeds.isPositive() && !input.proceedsAccount) {
    throw new FixedAssetError(
      'VALIDATION_ERROR',
      'proceedsAccount is required when there are proceeds'
    );
  }

  const zero = fyo.pesa(0);
  const due = cumulativeDepreciation(fyo, asset, date).sub(state.booked);
  const catchUp = due.isPositive() ? due : zero;
  const accumulated = state.accumulated.add(catchUp);
  const netBookValue = asset.cost.sub(accumulated);
  const gain = input.proceeds.sub(netBookValue);

  const rows: DocValueMap[] = [];
  if (catchUp.isPositive()) {
    rows.push(
      {
        account: asset.depreciationExpenseAccount,
        debit: catchUp,
        credit: zero,
        fixedAsset: asset.name,
      },
      {
        account: asset.accumulatedDepreciationAccount,
        debit: zero,
        credit: catchUp,
        fixedAsset: asset.name,
      }
    );
  }
  if (accumulated.isPositive()) {
    rows.push({
      account: asset.accumulatedDepreciationAccount,
      debit: accumulated,
      credit: zero,
      fixedAsset: asset.name,
    });
  }
  if (input.proceeds.isPositive()) {
    rows.push({
      account: input.proceedsAccount!,
      debit: input.proceeds,
      credit: zero,
    });
  }
  if (gain.isNegative()) {
    rows.push({ account: input.lossAccount, debit: gain.neg(), credit: zero });
  }
  rows.push({
    account: asset.assetAccount,
    debit: zero,
    credit: asset.cost,
    fixedAsset: asset.name,
  });
  if (gain.isPositive()) {
    rows.push({ account: input.gainAccount, debit: zero, credit: gain });
  }

  const entry = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate(date),
    // Task en1: with its English copy.
    ...remarkPair(fyo, (language) => disposalRemark(asset, language)),
    accounts: rows,
  } as DocValueMap);
  await entry.sync();
  return {
    journalEntry: entry.name!,
    cost: asset.cost,
    depreciationToDate: catchUp,
    accumulated,
    netBookValue,
    proceeds: input.proceeds,
    gain,
    checks: await indivisibleDisposalChecks(
      fyo,
      asset.name,
      date,
      input.proceeds.isPositive() ? input.proceedsAccount : undefined
    ),
  };
}

export interface RegisterLine {
  asset: string;
  assetName: string;
  status: 'Not in service' | 'In service' | 'Fully depreciated' | 'Disposed';
  inServiceDate: string;
  cost: Money;
  residualValue: Money;
  usefulLifeMonths: number;
  firstMonthRule: FirstMonthRule;
  accumulated: Money;
  netBookValue: Money;
  /** By the schedule, to `asOf` (what posted depreciation should reach). */
  scheduledToDate: Money;
  disposal: { entry: string; date: string } | null;
  /** Brought in part-way: the opening it continues from. */
  opening: {
    date: string;
    accumulated: Money;
    remainingLifeMonths: number;
  } | null;
  accounts: { asset: string; accumulated: string; expense: string };
  /** #113 C3: set only for an indivisible asset. */
  indivisible?: { fundingSource: string | null };
  /**
   * Task fa1 (#246): its accumulated depreciation account's state, and
   * words when that isn't reconciled (never that an entry is this asset's).
   */
  state: ReconciliationState;
  words: Words | null;
  /**
   * Task fa2 (#246 round 2): where its accumulated depreciation comes from
   * (opening, lines naming it, a person's matches); its valid matches dated
   * on or before asOf; and its lapsed matches (counted nowhere).
   */
  accumulatedBy: AmountSources;
  matches: RegisterMatch[];
  lapsedMatches: LapsedEntry[];
}

export interface RegisterMatch {
  id: string;
  entry: string;
  date: string;
  account: string;
  amount: Money;
  decidedBy: string;
  decidedAt: string | null;
  inClosedPeriod: boolean;
}

/** One account the register uses, next to the ledger (task fa1: why). */
export interface RegisterLedgerRow {
  account: string;
  balance: Money;
  register: Money;
  reconciliation: AccountReconciliation;
}

/**
 * The register's assets and the accounts they use, without saying whether
 * the register ties: that also takes the accounts no asset uses (task fa4),
 * which only fixedAssetRegister reads.
 */
export interface RegisteredAssets {
  asOf: string;
  lines: RegisterLine[];
  totals: { cost: Money; accumulated: Money; netBookValue: Money };
  /** The ledger's balances of the accounts the register uses, as at asOf. */
  ledger: {
    assetAccounts: RegisterLedgerRow[];
    accumulatedAccounts: RegisterLedgerRow[];
  };
}

export interface Register extends RegisteredAssets {
  ledger: RegisteredAssets['ledger'] & {
    /**
     * Task fa4 (#246 round 4): the other fixed asset and accumulated
     * depreciation accounts with a balance, which no asset in the register
     * at asOf uses (unregistered.ts).
     */
    unregisteredAccounts: UnregisteredAccount[];
    /**
     * Every account reconciled: equal amounts, and (task fa1, lead L-3) no
     * entry on an accumulated account that names no asset after an opening;
     * and (task fa4) no unregistered account.
     */
    ties: boolean;
  };
}

/** The register as at `asOf`, and how it ties to the ledger. */
export async function fixedAssetRegister(
  fyo: Fyo,
  asOf: string
): Promise<Register> {
  const { register, later, book } = await readRegister(fyo, asOf);
  const { assetAccounts, accumulatedAccounts } = register.ledger;
  const compared = [...assetAccounts, ...accumulatedAccounts];
  const unregistered = await unregisteredAccounts(fyo, {
    asOf,
    registered: new Set(compared.map((r) => r.account)),
    later,
    book,
  });
  return {
    ...register,
    ledger: {
      ...register.ledger,
      unregisteredAccounts: unregistered,
      ties:
        !unregistered.length &&
        compared.every((r) => r.reconciliation.state === 'reconciled'),
    },
  };
}

/**
 * The register's assets and their accounts only, for a caller that needs no
 * tie. Task fa4: the opening check, the match candidates and the
 * cooperative's checks don't pay for, or fail on, the read of the accounts
 * no asset uses.
 */
export async function registeredAssets(
  fyo: Fyo,
  asOf: string
): Promise<RegisteredAssets> {
  return (await readRegister(fyo, asOf)).register;
}

async function readRegister(
  fyo: Fyo,
  asOf: string
): Promise<{
  register: RegisteredAssets;
  /** Assets that come into the register at an opening after asOf. */
  later: FixedAssetRow[];
  book: MatchBook;
}> {
  const zero = fyo.pesa(0);
  const lines: RegisterLine[] = [];
  const later: FixedAssetRow[] = [];
  const book = await assetMatchBook(fyo);
  for (const a of await fixedAssets(fyo)) {
    if (a.openingDate && asOf < a.openingDate) {
      // Brought in part-way: in the register from its opening date.
      later.push(a);
      continue;
    }
    const state = await assetState(fyo, a, asOf, book);
    const disposed = Boolean(state.disposal);
    const cost = disposed ? zero : a.cost;
    const accumulated = state.accumulated;
    const scheduledToDate = cumulativeDepreciation(
      fyo,
      a,
      disposed ? state.disposal!.date : asOf
    );
    lines.push({
      asset: a.name,
      assetName: a.assetName,
      status: disposed
        ? 'Disposed'
        : a.inServiceDate > asOf
        ? 'Not in service'
        : accumulated.gte(a.cost.sub(a.residualValue))
        ? 'Fully depreciated'
        : 'In service',
      inServiceDate: a.inServiceDate,
      cost: a.cost,
      residualValue: a.residualValue,
      usefulLifeMonths: a.usefulLifeMonths,
      firstMonthRule: a.firstMonthRule,
      accumulated,
      netBookValue: cost.sub(accumulated),
      scheduledToDate,
      disposal: state.disposal,
      opening: a.openingDate
        ? {
            date: a.openingDate,
            accumulated: a.openingAccumulated,
            remainingLifeMonths: a.remainingLifeMonths,
          }
        : null,
      accounts: {
        asset: a.assetAccount,
        accumulated: a.accumulatedDepreciationAccount,
        expense: a.depreciationExpenseAccount,
      },
      ...(a.indivisible
        ? { indivisible: { fundingSource: a.fundingSource ?? null } }
        : {}),
      state: 'reconciled',
      words: null,
      accumulatedBy: state.accumulatedBy,
      matches: state.matches
        .filter(({ match }) => match.entryDate <= asOf)
        .map(({ match, amount }) => ({
          id: match.id,
          entry: match.entry,
          date: match.entryDate,
          account: match.account,
          amount,
          decidedBy: match.decidedBy,
          decidedAt: match.decidedAt,
          inClosedPeriod: match.inClosedPeriod,
        })),
      lapsedMatches: state.lapsedMatches.map((m) => lapsedEntry(fyo, m)),
    });
  }
  const sum = (f: (l: RegisterLine) => Money, ls = lines) =>
    ls.reduce((s, l) => s.add(f(l)), zero);
  const live = lines.filter((l) => l.status !== 'Disposed');
  const byAccount = async (
    key: 'asset' | 'accumulated',
    value: (l: RegisterLine) => Money,
    sign: 1 | -1
  ) => {
    const accounts = [...new Set(lines.map((l) => l.accounts[key]))].sort();
    const out: RegisterLedgerRow[] = [];
    for (const account of accounts) {
      const balance = (await balanceWithBookStart(fyo, account, asOf)).mul(
        sign
      );
      const register = sum(
        value,
        live.filter((l) => l.accounts[key] === account)
      );
      const reconciliation =
        key === 'asset'
          ? assetReconciliation(fyo, {
              account,
              asOf,
              ledger: balance,
              register,
            })
          : await accumulatedReconciliation(fyo, {
              account,
              asOf,
              ledger: balance,
              register,
              assets: lines
                .filter((l) => l.accounts.accumulated === account)
                .map((l) => ({
                  name: l.asset,
                  inServiceDate: l.inServiceDate,
                  openingDate: l.opening?.date ?? null,
                  liveAt: assetLiveAt({
                    inServiceDate: l.inServiceDate,
                    openingDate: l.opening?.date ?? null,
                  }),
                })),
              book,
            });
      // Task fa4 (L-4): an asset still to come may be what is missing.
      reconciliation.words = laterAssetWords(reconciliation, later, asOf);
      out.push({ account, balance, register, reconciliation });
    }
    return out;
  };
  const assetAccounts = await byAccount('asset', (l) => l.cost, 1);
  const accumulatedAccounts = await byAccount(
    'accumulated',
    (l) => l.accumulated,
    -1
  );
  for (const l of lines) {
    const r = accumulatedAccounts.find(
      (x) => x.account === l.accounts.accumulated
    )!.reconciliation;
    l.state = r.state;
    l.words = assetLineWords(l.asset, r);
  }
  return {
    register: {
      asOf,
      lines,
      totals: {
        cost: sum((l) => l.cost, live),
        accumulated: sum((l) => l.accumulated, live),
        netBookValue: sum((l) => l.netBookValue, live),
      },
      ledger: { assetAccounts, accumulatedAccounts },
    },
    later,
    book,
  };
}

/**
 * A journal line naming an asset is on one of its three accounts
 * (FIXED_ASSET_ACCOUNT), and the asset exists (NOT_FOUND). Called from
 * JournalEntry.validate for an entry not yet posted.
 */
export async function validateFixedAssetLines(entry: {
  fyo: Fyo;
  name?: string | null;
  accounts?: unknown;
}): Promise<void> {
  const lines = ((entry.accounts as Record<string, unknown>[]) ?? []).filter(
    (l) => l.fixedAsset
  );
  if (!lines.length) {
    return;
  }
  const assets = new Map(
    (await fixedAssets(entry.fyo)).map((a) => [a.name, a])
  );
  for (const l of lines) {
    const asset = assets.get(String(l.fixedAsset));
    if (!asset) {
      throw new FixedAssetError(
        'NOT_FOUND',
        `${entry.name ?? 'Journal entry'}: fixed asset "${String(
          l.fixedAsset
        )}" does not exist`
      );
    }
    const allowed = [
      asset.assetAccount,
      asset.accumulatedDepreciationAccount,
      asset.depreciationExpenseAccount,
    ];
    if (!allowed.includes(String(l.account))) {
      throw new FixedAssetError(
        'FIXED_ASSET_ACCOUNT',
        `${entry.name ?? 'Journal entry'}: a line naming ${asset.name} is on ` +
          `${String(l.account)}; it must be on its asset, accumulated ` +
          `depreciation or depreciation expense account (${allowed.join(', ')})`
      );
    }
  }
}

/**
 * An asset brought in part-way must already be in the ledger as at its
 * opening date (OPENING_NOT_IN_LEDGER): its cost within the asset
 * account's balance, and its opening accumulated depreciation within the
 * accumulated account's credit balance, beyond what the assets already
 * registered there as at that date hold. Nothing is posted for it.
 *
 * Task vn10: the ledger as at the day before the books start holds what
 * their Opening Entries bring in (balanceWithBookStart). An asset already
 * brought in with a later opening isn't in the register at this one's date,
 * so the later dates are checked too: the same balance isn't counted twice,
 * whichever date comes first.
 */
export async function assertOpeningInLedger(
  fyo: Fyo,
  input: {
    code: string;
    openingDate: string;
    cost: Money;
    openingAccumulated: Money;
    assetAccount: string;
    accumulatedDepreciationAccount: string;
  }
): Promise<void> {
  const onAccounts = (await fixedAssets(fyo)).filter(
    (a) =>
      a.assetAccount === input.assetAccount ||
      a.accumulatedDepreciationAccount === input.accumulatedDepreciationAccount
  );
  const later = onAccounts
    .filter((a) => a.openingDate && a.openingDate > input.openingDate)
    .map((a) => a.openingDate!);
  for (const asOf of [input.openingDate, ...new Set(later.sort())]) {
    await assertHeldAsAt(fyo, input, asOf);
  }
}

/** assertOpeningInLedger at one date. */
async function assertHeldAsAt(
  fyo: Fyo,
  input: Parameters<typeof assertOpeningInLedger>[1],
  asOf: string
): Promise<void> {
  const register = await registeredAssets(fyo, asOf);
  // Only what the ledger can hold at the opening date: assets in service
  // by then (an asset bought later and registered first is not in the
  // balance as at the opening; verifier-2 r16). Assets brought in with a
  // later opening are not in the register at that date.
  const live = register.lines.filter(
    (l) => l.status !== 'Disposed' && l.inServiceDate <= asOf
  );
  const checks: [string, Money, Money, string][] = [
    [
      input.assetAccount,
      await balanceWithBookStart(fyo, input.assetAccount, asOf),
      live
        .filter((l) => l.accounts.asset === input.assetAccount)
        .reduce((a, l) => a.add(l.cost), fyo.pesa(0))
        .add(input.cost),
      'cost',
    ],
    [
      input.accumulatedDepreciationAccount,
      (
        await balanceWithBookStart(
          fyo,
          input.accumulatedDepreciationAccount,
          asOf
        )
      ).neg(),
      live
        .filter(
          (l) => l.accounts.accumulated === input.accumulatedDepreciationAccount
        )
        .reduce((a, l) => a.add(l.accumulated), fyo.pesa(0))
        .add(input.openingAccumulated),
      'opening accumulated depreciation',
    ],
  ];
  for (const [account, ledger, registered, what] of checks) {
    if (registered.gt(ledger)) {
      throw new FixedAssetError(
        'OPENING_NOT_IN_LEDGER',
        `${input.code}: as at ${asOf}, ${account} holds ` +
          `${ledger.round(
            companyDecimals(fyo)
          )}, less than the register would hold ` +
          `with this asset's ${what} (${registered.round(
            companyDecimals(fyo)
          )}). Bring in only what the ledger already has; ` +
          'nothing is posted for an opening.'
      );
    }
  }
}

export interface PostedDisposal {
  entry: string;
  date: string;
  asset: string;
  assetAccount: string;
  accumulatedDepreciationAccount: string;
  /** The cost taken off the asset account. */
  cost: Money;
  /** The accumulated depreciation taken off (its debit in the entry). */
  accumulatedRemoved: Money;
  /** Positive a gain, negative a loss: the entry's lines not naming the asset on income or expense accounts. */
  gain: Money;
  /** The gain or loss lines' accounts, with their credit − debit. */
  gainAccounts: { account: string; amount: Money }[];
}

/**
 * Every posted disposal (an entry crediting an asset's account on a line
 * naming it) dated on or before `toDate`, for the cash flow (r6: proceeds
 * in investing, the gain or loss out of operating).
 */
export async function postedDisposals(
  fyo: Fyo,
  toDate: string
): Promise<PostedDisposal[]> {
  const out: PostedDisposal[] = [];
  const rootTypes = new Map<string, string>();
  const rootType = async (account: string) => {
    if (!rootTypes.has(account)) {
      rootTypes.set(
        account,
        String(
          (await fyo.getValue(ModelNameEnum.Account, account, 'rootType')) ?? ''
        )
      );
    }
    return rootTypes.get(account)!;
  };
  const book = await assetMatchBook(fyo);
  for (const asset of await fixedAssets(fyo)) {
    const state = await assetState(fyo, asset, toDate, book);
    if (!state.disposal) {
      continue;
    }
    const { entry, date } = state.disposal;
    const lines = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
      fields: ['account', 'debit', 'credit', 'fixedAsset'],
      filters: { parent: entry },
    })) as Record<string, unknown>[];
    const zero = fyo.pesa(0);
    let cost = zero;
    let accumulatedRemoved = zero;
    let gain = zero;
    const gainAccounts: PostedDisposal['gainAccounts'] = [];
    for (const l of lines) {
      const account = String(l.account);
      const debit = money(fyo, l.debit);
      const credit = money(fyo, l.credit);
      if (String(l.fixedAsset ?? '') === asset.name) {
        if (account === asset.assetAccount) {
          cost = cost.add(credit).sub(debit);
        } else if (account === asset.accumulatedDepreciationAccount) {
          accumulatedRemoved = accumulatedRemoved.add(debit);
        }
        continue;
      }
      const rt = await rootType(account);
      if (rt === 'Income' || rt === 'Expense') {
        const amount = credit.sub(debit);
        gain = gain.add(amount);
        gainAccounts.push({ account, amount });
      }
    }
    out.push({
      entry,
      date,
      asset: asset.name,
      assetAccount: asset.assetAccount,
      accumulatedDepreciationAccount: asset.accumulatedDepreciationAccount,
      cost,
      accumulatedRemoved,
      gain,
      gainAccounts,
    });
  }
  return out;
}

/** A journal line naming an asset, as a draft tool gives it (task fa1). */
export interface AssetJournalLine {
  account: string;
  /** Debit positive, credit negative. */
  amount: Money;
  fixedAsset: string;
}

/**
 * Task fa1 (#246): the rules for a hand-booked journal entry's lines that
 * name a fixed asset (create_draft_journal_entry `lines[].fixedAsset`).
 * Throws a FixedAssetError whose `line` is the index in `lines` (in
 * order: the first line wrong, then each asset's totals):
 * - NOT_FOUND: no such asset;
 * - FIXED_ASSET_ACCOUNT: not on its asset, accumulated or expense account;
 * - FIXED_ASSET_DISPOSAL_LINE: a credit on its asset account (a disposal:
 *   create_draft_asset_disposal);
 * - ASSET_DISPOSED: it has a posted disposal;
 * - FIXED_ASSET_BEFORE_OPENING: dated on or before its opening date (the
 *   opening holds that history; lead's control 2: acquisitions too);
 * - FIXED_ASSET_BEFORE_IN_SERVICE: depreciation dated before it was put
 *   in use (an acquisition may be dated before, without an opening);
 * - FIXED_ASSET_UNPAIRED: its expense lines (debit − credit) differ from
 *   its accumulated lines (credit − debit) in the entry;
 * - FIXED_ASSET_OVER_DEPRECIATED: what is booked for it (its opening,
 *   posted and drafts) with this entry above cost − residual, or below 0.
 * Not in JournalEntry.validate: the disposal draft has such lines.
 */
export async function checkJournalAssetLines(
  fyo: Fyo,
  date: string,
  lines: AssetJournalLine[]
): Promise<void> {
  if (!lines.length) return;
  const fail = (line: number, code: string, message: string) => {
    const e = new FixedAssetError(code, message);
    (e as FixedAssetError & { line: number }).line = line;
    throw e;
  };
  const assets = new Map((await fixedAssets(fyo)).map((a) => [a.name, a]));
  const states = new Map<string, AssetState>();
  const book = await assetMatchBook(fyo);
  const zero = fyo.pesa(0);
  const totals = new Map<
    string,
    { first: number; expense: Money; accumulated: Money }
  >();
  for (const [i, l] of lines.entries()) {
    const asset = assets.get(l.fixedAsset);
    if (!asset) {
      fail(i, 'NOT_FOUND', `fixed asset "${l.fixedAsset}" does not exist`);
      return;
    }
    const kind =
      l.account === asset.assetAccount
        ? 'asset'
        : l.account === asset.accumulatedDepreciationAccount
        ? 'accumulated'
        : l.account === asset.depreciationExpenseAccount
        ? 'expense'
        : null;
    if (!kind)
      fail(
        i,
        'FIXED_ASSET_ACCOUNT',
        `a line naming ${asset.name} is on ${l.account}; it must be on its asset, accumulated depreciation or depreciation expense account (${asset.assetAccount}, ${asset.accumulatedDepreciationAccount}, ${asset.depreciationExpenseAccount})`
      );
    if (kind === 'asset' && l.amount.isNegative())
      fail(
        i,
        'FIXED_ASSET_DISPOSAL_LINE',
        `a credit to ${asset.name}'s asset account takes it out of the register: that is a disposal, drafted with create_draft_asset_disposal (it adds the depreciation still due and the gain or loss). Nothing was drafted.`
      );
    if (!states.has(asset.name))
      states.set(asset.name, await assetState(fyo, asset, undefined, book));
    const state = states.get(asset.name)!;
    if (state.disposal)
      fail(
        i,
        'ASSET_DISPOSED',
        `${asset.name} was disposed of on ${state.disposal.date} (${state.disposal.entry}); cancel that disposal first if it was wrong. Nothing was drafted.`
      );
    if (asset.openingDate && date <= asset.openingDate)
      fail(
        i,
        'FIXED_ASSET_BEFORE_OPENING',
        `${asset.name} was brought in as at ${asset.openingDate}: what was booked for it up to then is in its opening already, so a line naming it dated ${date} would count it twice. Leave the asset off this line. Nothing was drafted.`
      );
    if (kind !== 'asset' && date < asset.inServiceDate)
      fail(
        i,
        'FIXED_ASSET_BEFORE_IN_SERVICE',
        `${asset.name} was put in use on ${asset.inServiceDate}; it has no depreciation on ${date}. Nothing was drafted.`
      );
    const t = totals.get(asset.name) ?? {
      first: i,
      expense: zero,
      accumulated: zero,
    };
    if (kind === 'expense') t.expense = t.expense.add(l.amount);
    if (kind === 'accumulated') t.accumulated = t.accumulated.sub(l.amount);
    totals.set(asset.name, t);
  }
  for (const [name, t] of totals) {
    const asset = assets.get(name)!;
    if (!t.expense.eq(t.accumulated))
      fail(
        t.first,
        'FIXED_ASSET_UNPAIRED',
        `the lines naming ${name} book ${t.expense.round(
          companyDecimals(fyo)
        )} of depreciation expense and ${t.accumulated.round(
          companyDecimals(fyo)
        )} of accumulated depreciation; they must be equal (debit its expense account and credit its accumulated account by the same amount, or the other way to reverse); otherwise the register's depreciation and its accumulated depreciation would drift apart. Nothing was drafted.`
      );
    const depreciable = asset.cost.sub(asset.residualValue);
    const after = states.get(name)!.booked.add(t.expense);
    if (after.gt(depreciable) || after.isNegative())
      fail(
        t.first,
        'FIXED_ASSET_OVER_DEPRECIATED',
        `${name} has ${states
          .get(name)!
          .booked.round(
            companyDecimals(fyo)
          )} of depreciation booked (its opening, posted entries and drafts); with this entry it would be ${after.round(
          companyDecimals(fyo)
        )}, outside 0 to its cost less residual value, ${depreciable.round(
          companyDecimals(fyo)
        )}. Nothing was drafted.`
      );
  }
}
