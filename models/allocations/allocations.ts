/**
 * Pacioli (#38): prepaid expenses and deferred revenue, spread over the
 * months they cover.
 *
 * A schedule (schema AllocationSchedule) is linked to the posted document
 * that put the amount on the balance account: a purchase invoice (or a
 * journal entry) whose line is on the prepaid account (TT133 242; e.g.
 * Prepaid Expenses), or a sales invoice (or journal entry) on the deferred
 * revenue account (TT133 3387; e.g. Deferred Revenue). It has a total, a
 * first month, a number of months, and the target account (the expense,
 * or the income). It never posts: it drafts what is due, for approval.
 *
 * - **The schedule:** each month takes round(total / months) to the
 *   company currency's minor unit, and the last month takes the rest, so
 *   rounding lands in the last month. Allocated to a date = the months
 *   ended by then (from the first month), at most all of them, and never
 *   more than the total: a very small total rounded up would pass it before
 *   the last month (task al1). A schedule booked above its total drafts
 *   nothing and is named (`aboveTotal`).
 * - **What is booked** is read from journal lines naming the schedule
 *   (`JournalEntryAccount.allocationSchedule`, signed in the content when
 *   set) on its target account: a prepaid expense's debits, deferred
 *   revenue's credits; posted or in a draft not cancelled.
 * - **The monthly draft** (draftMonthlyAllocations): one journal entry
 *   dated the month's end, two lines per schedule (prepaid: Dr expense / Cr
 *   prepaid; deferred: Dr deferred / Cr income), each naming the schedule.
 *   Due = allocated to the month's end − what is booked up to then, so
 *   running it twice drafts nothing new. When entries are dated later, only
 *   what they leave room for is drafted (task al1, #251: allocationDue, the
 *   rule depreciation has), and a schedule they already cover is named
 *   (`coveredLater`).
 * - **Remaining** = total − posted allocations; the remaining of all the
 *   schedules on an account equal its balance when the account holds only
 *   scheduled amounts (allocationSchedules' `ledger.ties`).
 * - **The source** cannot be cancelled while allocations of its schedules
 *   are posted (ALLOCATIONS_POSTED): cancel the allocations first. Once it
 *   is cancelled (task al1, #282) the schedule has nothing to spread: no
 *   month is drafted for it, an entry booking for it can't be posted
 *   (assertAllocationSourcesLive), the states leave it out, and both answers
 *   name it (`sourceCancelled`).
 * - **A return of the source** (task al1, #283) lowers what is spread, from
 *   its month on; sourceReturns.ts has the rule. Both answers name it
 *   (`returned`).
 * - **An account with a balance and no schedule** (task al1, #255) is named
 *   (`withoutSchedule`, accountsWithoutSchedule.ts), and the states then
 *   don't tie: it is a reminder, not an error.
 * - **Brought in part-way** (r6: a balance whose earlier months were booked
 *   before the schedule was registered, e.g. by hand): `openingDate` (a
 *   month's last day) with the remaining amount as `total` and the
 *   remaining months as `months`, from the month after; the source is
 *   optional. Nothing is posted for the opening: the balance is in the
 *   ledger already (assertOpeningInLedger). Before its opening date the
 *   schedule is not in the states, nor in the tie.
 */
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import {
  coveredLaterWords,
  partlyLaterWords,
} from 'models/fixedAssets/laterDepreciationWords';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { Words, amountIn, dayIn } from 'models/fixedAssets/reconciliation';
import { balanceWithBookStart } from 'models/openings/bookStart';
import {
  MonthRoom,
  ScheduleEntry,
  entriesAfter,
  monthEndOf,
  monthRoom,
} from 'models/schedules/monthRoom';
import { ModelNameEnum } from 'models/types';
import {
  BeforeSource,
  ClosedDraft,
  ClosedMonth,
  EarlierYear,
  beforeSource,
  closedDrafts,
  closedMonth,
  earlierYearAmount,
} from './closedMonths';
import {
  AccountWithoutSchedule,
  accountsWithoutSchedule,
} from './accountsWithoutSchedule';
import {
  PageWords,
  ReturnedState,
  returnToComeWords,
  returnedWords,
  stillPostedWords,
} from './returnedWords';
import {
  BillWithoutSchedule,
  SourceSpread,
  aboveSourceWords,
  postedOn,
  sourcesWithoutSchedule,
} from './sourceSpread';
import {
  ReturnEffect,
  SourceReturn,
  leftAt,
  returnEffects,
  sourcesWithReturns,
  spreadAfterReturns,
  ReturnToCome,
} from './sourceReturns';
import { UnpaidDeferred, unpaidOnDeferred } from './unpaidDeferred';
import {
  differsForOne,
  takenBackByHand,
  takenBackWords,
} from './takenBackByHand';
import type { Money } from 'pesa';
import { getCurrencyMinorUnit, roundHalfAwayFromZero } from 'utils/currency';
import {
  parseCalendarDate,
  storedCalendarDate,
  toCalendarDate,
} from 'utils/dates';
import { remarkMonth, remarkPair } from 'utils/remarks';
import { REMARK_WORDS } from 'utils/remarkWords';

export class AllocationError extends ValidationError {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'AllocationError';
    this.code = code;
  }
}

export type AllocationKind = 'Prepaid Expense' | 'Deferred Revenue';

export interface ScheduleRow {
  name: string;
  kind: AllocationKind;
  sourceType: string;
  sourceName: string;
  total: Money;
  startMonth: string;
  months: number;
  balanceAccount: string;
  targetAccount: string;
  /** Brought in part-way: the month end its remaining is as at, else null. */
  openingDate: string | null;
  /** The source document's date ('' without a source). */
  sourceDate: string;
  /** Task al1 (#282): it has a source, and that is cancelled. */
  sourceCancelled: boolean;
  /** When it was made (ms). */
  created: number;
  /** Task al1 (#283): what returns of its source did; unset when none. */
  returns?: ReturnEffect;
}

const money = (fyo: Fyo, v: unknown) =>
  fyo.pesa(v === null || v === undefined || v === '' ? 0 : String(v));
const decimals = (fyo: Fyo) =>
  getCurrencyMinorUnit(
    (fyo.singles.SystemSettings?.currency as string) || 'USD'
  )?.decimals ?? 2;

/** Months of the schedule ended by `date` (0..months). */
export function monthsEnded(
  startMonth: string,
  months: number,
  date: string
): number {
  const [sy, sm] = startMonth.split('-').map(Number);
  const [y, m] = date.split('-').map(Number);
  const ended =
    y * 12 +
    (m - 1) -
    (sy * 12 + (sm - 1)) +
    (date === monthEndOf(date.slice(0, 7)) ? 1 : 0);
  return Math.max(0, Math.min(months, ended));
}

type Spread = Pick<ScheduleRow, 'startMonth' | 'months' | 'total' | 'returns'>;

/** The monthly amount; the last month takes the rest. */
export function monthlyAmount(fyo: Fyo, s: Spread, asOf?: string): Money {
  if (s.returns)
    return spreadAfterReturns(fyo, s, s.returns, decimals(fyo), asOf).monthly;
  return roundHalfAwayFromZero(s.total.div(String(s.months)), decimals(fyo));
}

/** Allocated by the schedule to `date`: never more than its total. */
export function allocatedTo(
  fyo: Fyo,
  s: Spread,
  date: string,
  /** Only the returns dated up to then (#283); all of them without it. */
  asOf?: string
): Money {
  const k = monthsEnded(s.startMonth, s.months, date);
  if (s.returns)
    return spreadAfterReturns(fyo, s, s.returns, decimals(fyo), asOf).to[k];
  if (k >= s.months) {
    return s.total;
  }
  // By size, so a negative total would be held at its own side.
  const to = monthlyAmount(fyo, s).mul(String(k));
  return to.abs().gt(s.total.abs()) ? s.total : to;
}

export async function allocationSchedules(fyo: Fyo): Promise<ScheduleRow[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AllocationSchedule, {
    fields: [
      'name',
      'kind',
      'sourceType',
      'sourceName',
      'total',
      'startMonth',
      'months',
      'balanceAccount',
      'targetAccount',
      'openingDate',
      'created',
    ],
  })) as Record<string, unknown>[];
  // The sources' dates, one query per source type.
  const sourceDates = new Map<string, string>();
  const live = new Set<string>();
  for (const type of new Set(rows.map((r) => r.sourceType).filter(Boolean))) {
    const names = rows
      .filter((r) => r.sourceType === type && r.sourceName)
      .map((r) => String(r.sourceName));
    for (const d of (await fyo.db.getAllRaw(String(type), {
      fields: ['name', 'date', 'cancelled'],
      filters: { name: ['in', names] },
    })) as Record<string, unknown>[]) {
      sourceDates.set(
        `${String(type)}|${String(d.name)}`,
        storedCalendarDate(d.date as string) ?? ''
      );
      if (!d.cancelled) live.add(`${String(type)}|${String(d.name)}`);
    }
  }
  const schedules: ScheduleRow[] = rows
    .map((r) => ({
      name: String(r.name),
      created: new Date(r.created as string).getTime() || 0,
      kind: r.kind as AllocationKind,
      sourceType: r.sourceType ? String(r.sourceType) : '',
      sourceName: r.sourceName ? String(r.sourceName) : '',
      total: money(fyo, r.total),
      startMonth: String(r.startMonth),
      months: Number(r.months ?? 0),
      balanceAccount: String(r.balanceAccount),
      targetAccount: String(r.targetAccount),
      openingDate: r.openingDate
        ? toCalendarDate(r.openingDate as string) ?? null
        : null,
      sourceDate:
        sourceDates.get(`${String(r.sourceType)}|${String(r.sourceName)}`) ??
        '',
      // Cancelled, or deleted since: a posted source can only go that way.
      sourceCancelled:
        Boolean(r.sourceType && r.sourceName) &&
        !live.has(`${String(r.sourceType)}|${String(r.sourceName)}`),
    }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const effects = await returnEffects(fyo, schedules);
  for (const s of schedules) s.returns = effects.get(s.name);
  return schedules;
}

interface Booked {
  /** Posted and drafted (on the target account). */
  booked: Money;
  /** Posted to `asOf`. */
  posted: Money;
  draftEntries: string[];
  postedEntries: string[];
}

/** Each entry naming a schedule on its target account, not cancelled. */
async function entriesOf(fyo: Fyo, s: ScheduleRow): Promise<ScheduleEntry[]> {
  const lines = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: ['parent', 'account', 'debit', 'credit'],
    filters: { allocationSchedule: s.name, account: s.targetAccount },
  })) as Record<string, unknown>[];
  if (!lines.length) {
    return [];
  }
  const entries = new Map(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
        fields: ['name', 'date', 'submitted', 'cancelled'],
        filters: {
          name: ['in', [...new Set(lines.map((l) => String(l.parent)))]],
        },
      })) as Record<string, unknown>[]
    )
      .filter((e) => !e.cancelled)
      .map((e) => [String(e.name), e])
  );
  const byEntry = new Map<string, ScheduleEntry>();
  const prepaid = s.kind === 'Prepaid Expense';
  for (const l of lines) {
    const e = entries.get(String(l.parent));
    if (!e) continue;
    const amount = prepaid
      ? money(fyo, l.debit).sub(money(fyo, l.credit))
      : money(fyo, l.credit).sub(money(fyo, l.debit));
    const entry = String(e.name);
    byEntry.set(entry, {
      entry,
      date: storedCalendarDate(e.date as string) ?? '',
      amount: amount.add(byEntry.get(entry)?.amount ?? fyo.pesa(0)),
      submitted: Boolean(e.submitted),
      match: false,
    });
  }
  return [...byEntry.values()];
}

/** What has been booked for a schedule. */
export async function bookedFor(
  fyo: Fyo,
  s: ScheduleRow,
  asOf = '9999-12-31'
): Promise<Booked> {
  const entries = await entriesOf(fyo, s);
  const posted = entries.filter((e) => e.submitted);
  const sum = (es: ScheduleEntry[]) =>
    es.reduce((a, e) => a.add(e.amount), fyo.pesa(0));
  const names = (es: ScheduleEntry[]) => es.map((e) => e.entry).sort();
  return {
    booked: sum(entries),
    posted: sum(posted.filter((e) => e.date <= asOf)),
    draftEntries: names(entries.filter((e) => !e.submitted)),
    postedEntries: names(posted),
  };
}

/** What a schedule still needs in the month ending `date` (monthRoom). */
export async function allocationDue(
  fyo: Fyo,
  s: ScheduleRow,
  date: string
): Promise<
  MonthRoom & {
    later: ScheduleEntry[];
    bookedInAll: Money;
    /** Every entry of it, the latest first. */
    entries: ScheduleEntry[];
  }
> {
  const entries = (await entriesOf(fyo, s)).filter((e) => !e.amount.isZero());
  return {
    ...monthRoom({
      date,
      entries,
      opening: fyo.pesa(0),
      scheduledTo: (end) => allocatedTo(fyo, s, end),
    }),
    later: entriesAfter(entries, date),
    bookedInAll: entries.reduce((a, e) => a.add(e.amount), fyo.pesa(0)),
    entries: entriesAfter(entries, '').reverse(),
  };
}

export interface AllocationLine {
  schedule: string;
  kind: AllocationKind;
  amount: Money;
  allocatedToDate: Money;
  /** Booked or drafted for it to the month's end. */
  bookedBefore: Money;
  /** Entries dated later hold part of what is due; `amount` is the rest. */
  partly?: { due: Money; later: ScheduleEntry[]; words: Words };
  /** Issue 319: what of `amount` belongs to an earlier financial year. */
  earlierYear?: EarlierYear;
}

/** Task al1: due by its own date, held by entries dated later. */
export interface CoveredAllocation {
  schedule: string;
  kind: AllocationKind;
  due: Money;
  /** How far those entries go above the schedule (0 when they don't). */
  over: Money;
  later: ScheduleEntry[];
  words: Words;
}

/** Task al1: more is booked or drafted for it than its total. */
export interface AllocationAboveTotal {
  schedule: string;
  kind: AllocationKind;
  total: Money;
  booked: Money;
  above: Money;
  /** What is booked or drafted for it, the latest first. */
  entries: ScheduleEntry[];
  words: Words;
}

/** Task al1 (#282): its source is cancelled, so nothing is left to spread. */
export interface CancelledSource {
  schedule: string;
  kind: AllocationKind;
  balanceAccount: string;
  source: { schemaName: string; name: string };
  /** Still posted for it, as at the date asked. */
  posted: Money;
  draftEntries: string[];
  /** Empty once nothing is left to correct for them. */
  postedEntries: string[];
  words: PageWords;
}

/**
 * How far an account is from what its schedules still have to spread, over
 * all dates: 0 when it agrees. An owner may have taken months back with an
 * entry that names no schedule, and must not be asked to do it again.
 */
async function accountDiffers(
  fyo: Fyo,
  account: string,
  schedules: ScheduleRow[]
): Promise<Money> {
  let left = fyo.pesa(0);
  for (const s of schedules) {
    if (s.sourceCancelled) continue;
    if (s.returns?.stopped) continue;
    const { posted } = await bookedFor(fyo, s);
    const rest = (s.returns ? leftAt(fyo, s.returns) : s.total).sub(posted);
    // As in the states: below 0 only for one that no return changes.
    const changed = s.returns && changedBy(s, s.returns).length;
    if (!changed || rest.isPositive()) left = left.add(rest);
  }
  const net = await balanceWithBookStart(fyo, account, '9999-12-31');
  const deferred = schedules[0].kind === 'Deferred Revenue';
  return (deferred ? net.neg() : net).sub(left);
}

/**
 * How far the account is from its schedules on account of `s`, and what to
 * say when others on it were touched too (issue 320); `document`: what an
 * entry that corrects it would be linked to.
 */
async function differsFor(
  fyo: Fyo,
  s: ScheduleRow,
  document: string
): Promise<{ differs: Money; hand: PageWords | null; settled: boolean }> {
  const on = (await allocationSchedules(fyo)).filter(
    (x) => x.balanceAccount === s.balanceAccount
  );
  const all = await accountDiffers(fyo, s.balanceAccount, on);
  const back = await takenBackByHand(fyo, s.balanceAccount, on, all);
  if (!back) return { differs: all, hand: null, settled: all.isZero() };
  const differs = differsForOne(fyo, back, s.name);
  return {
    differs,
    hand: takenBackWords(fyo, back, s, document),
    settled: differs.isZero(),
  };
}

async function cancelledSource(
  fyo: Fyo,
  s: ScheduleRow,
  asOf?: string
): Promise<CancelledSource> {
  const b = await bookedFor(fyo, s, asOf);
  // Taken back in full, at whatever date: nothing is left to cancel.
  const all = asOf ? (await bookedFor(fyo, s)).posted : b.posted;
  const posted = all.isZero() ? '' : b.postedEntries.join(', ');
  const by = posted ? await differsFor(fyo, s, s.sourceName) : null;
  const postedEntries = !by || by.settled ? [] : b.postedEntries;
  const stillPosted = by
    ? stillPostedWords(fyo, s.balanceAccount, posted, all, by.differs, by.hand)
    : { en: '', vi: '', pl: '' };
  const drafts = b.draftEntries.join(', ');
  const several = b.draftEntries.length > 1;
  const draftWords = {
    en: several
      ? ` These drafts can't be posted: ${drafts}. Discard them and draft those months again: ${s.name} is left out.`
      : ` The draft ${drafts} can't be posted. Discard it and draft that month again: ${s.name} is left out.`,
    vi: several
      ? ` Không thể ghi sổ các bản nháp: ${drafts}. Hãy bỏ các bản nháp này rồi lập lại phân bổ các tháng đó, không gồm ${s.name}.`
      : ` Không thể ghi sổ bản nháp ${drafts}. Hãy bỏ bản nháp này rồi lập lại phân bổ tháng đó, không gồm ${s.name}.`,
    pl: several
      ? ` Tych szkiców nie można zaksięgować: ${drafts}. Usuń je i przygotuj szkice za te miesiące ponownie, bez harmonogramu ${s.name}.`
      : ` Szkicu ${drafts} nie można zaksięgować. Usuń go i przygotuj szkic za ten miesiąc ponownie, bez harmonogramu ${s.name}.`,
  };
  return {
    schedule: s.name,
    kind: s.kind,
    balanceAccount: s.balanceAccount,
    source: { schemaName: s.sourceType, name: s.sourceName },
    posted: b.posted,
    draftEntries: b.draftEntries,
    postedEntries,
    words: {
      en:
        `Nothing is drafted for ${s.name}: ${s.sourceName}, which it spreads, is cancelled.` +
        stillPosted.en +
        (drafts ? draftWords.en : '') +
        ' If the document was made again, ask your agent to set up a new schedule for the new one.',
      vi:
        `Không lập phân bổ cho ${s.name}: chứng từ gốc ${s.sourceName} đã bị hủy.` +
        stillPosted.vi +
        (drafts ? draftWords.vi : '') +
        ' Nếu đã lập lại chứng từ, hãy nhờ trợ lý lập lịch phân bổ mới cho chứng từ mới.',
      pl:
        `Dla harmonogramu ${s.name} nic nie jest przygotowywane: dokument ${s.sourceName}, który rozlicza, jest anulowany.` +
        stillPosted.pl +
        (drafts ? draftWords.pl : '') +
        ' Jeśli dokument wystawiono ponownie, poproś agenta o nowy harmonogram dla nowego dokumentu.',
    },
  };
}

/** Task al1 (#283): its source was returned, in all or part. */
export interface ReturnedSource {
  schedule: string;
  kind: AllocationKind;
  balanceAccount: string;
  source: { schemaName: string; name: string };
  state: ReturnedState;
  returns: SourceReturn[];
  givenBack: Money;
  /** What it spreads in all after them. */
  left: Money;
  /** As at the date asked. */
  posted: Money;
  /** Drafts to discard: made before the return, and not right after it. */
  draftEntries: string[];
  /** More is booked than is left, and nothing has taken it back yet. */
  toCorrect: boolean;
  words: PageWords;
}

/** The returns that change it; none when made for the reduced amount. */
function changedBy(
  s: ScheduleRow,
  e: ReturnEffect,
  asOf = '9999-12-31'
): SourceReturn[] {
  const given = e.given.filter((r) => r.date <= asOf);
  if (given.length) return given;
  return e.start.lt(s.total) ? e.before : [];
}

/** What to say of a schedule's returns dated up to `asOf`; null: nothing. */
async function returnedSource(
  fyo: Fyo,
  s: ScheduleRow,
  asOf = '9999-12-31',
  /** The day the words are read for: a month drafted asks for all dates. */
  day = asOf
): Promise<ReturnedSource | null> {
  const e = s.returns;
  if (!e) return null;
  const stopped = e.stopped && e.stopped.date <= asOf ? e.stopped : null;
  const returns = stopped?.returns ?? changedBy(s, e, asOf);
  if (!returns.length) return null;
  const entries = await entriesOf(fyo, s);
  const sum = (es: ScheduleEntry[]) =>
    es.reduce((a, x) => a.add(x.amount), fyo.pesa(0));
  const posted = sum(entries.filter((x) => x.submitted && x.date <= asOf));
  const left = leftAt(fyo, e, asOf);
  const state: ReturnedState = stopped
    ? 'stopped'
    : posted.gt(left)
    ? 'too-much-booked'
    : left.isZero()
    ? 'nothing-left'
    : 'reduced';
  const spread = spreadAfterReturns(fyo, s, e, decimals(fyo), asOf);
  const first = returns[0].date.slice(0, 7);
  // A month before the return keeps its amount, so its draft may stay,
  // unless they would book more than is left.
  const every = state !== 'reduced' || sum(entries).gt(left);
  const open = entries.filter(
    (x) => !x.submitted && (every || x.date.slice(0, 7) >= first)
  );
  const made = open.length
    ? ((await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
        fields: ['name', 'created'],
        filters: { name: ['in', open.map((x) => x.entry)] },
      })) as Record<string, unknown>[])
    : [];
  const draftEntries = made
    .filter((d) => new Date(d.created as string).getTime() < e.entered)
    .map((d) => String(d.name))
    .sort();
  // #283: months the old version booked in full, and an owner may have
  // taken the excess back by hand: how far ahead it was at a month's end
  // since the return, at the most, and how far it is on `day`.
  const bookedBy = (d: string) =>
    sum(entries.filter((x) => x.submitted && x.date <= d));
  const aheadOn = (d: string) => bookedBy(d).sub(allocatedTo(fyo, s, d, asOf));
  const largest = (a: Money, b: Money) => (b.gt(a) ? b : a);
  const zero = fyo.pesa(0);
  const since = new Set(
    entries
      .filter((x) => x.submitted && x.date <= asOf)
      .map((x) => monthEndOf(x.date.slice(0, 7)))
      .filter((d) => d >= returns[0].date)
  );
  const partly = state === 'reduced';
  const most = partly ? [...since].map(aheadOn).reduce(largest, zero) : zero;
  const ahead = partly ? largest(aheadOn(day), zero) : zero;
  const by =
    state === 'too-much-booked' || most.isPositive()
      ? await differsFor(fyo, s, returns[returns.length - 1].name)
      : null;
  const differs = by?.differs ?? zero;
  const aboveInAll = sum(entries.filter((x) => x.submitted)).sub(
    leftAt(fyo, e)
  );
  const givenBack = returns.reduce((a, r) => a.add(r.amount), fyo.pesa(0));
  // A return dated after its last month leaves no month to change.
  const ended = monthsEnded(s.startMonth, s.months, monthEndOf(first));
  return {
    schedule: s.name,
    kind: s.kind,
    balanceAccount: s.balanceAccount,
    source: { schemaName: s.sourceType, name: s.sourceName },
    state,
    returns,
    givenBack,
    left,
    posted,
    draftEntries,
    toCorrect: state === 'too-much-booked' && !by?.settled,
    words: returnedWords(fyo, {
      schedule: s.name,
      source: s.sourceName,
      returns: returns.map((r) => r.name),
      amount: givenBack,
      state,
      left,
      booked: posted,
      monthly: spread.monthly,
      from:
        monthsEnded(s.startMonth, s.months + 1, monthEndOf(first)) > s.months &&
        ended === s.months
          ? null
          : spread.from,
      newer: stopped?.newer ?? [],
      rest: stopped?.newer.length ? await outsideSchedules(fyo, s) : null,
      opening: Boolean(s.openingDate),
      account: s.balanceAccount,
      target: s.targetAccount,
      differs,
      hand: by?.hand ?? null,
      untouched: differs.eq(aboveInAll.neg()),
      most,
      ahead,
      drafts: draftEntries,
    }),
  };
}

/**
 * The schedules that a return, still a draft, leaves with more booked than is
 * left of its source: what its approval says before it posts. One that only
 * stops isn't among them, as no month of it is wrong.
 */
export async function bookedPastReturn(
  fyo: Fyo,
  toCome: ReturnToCome
): Promise<{ schedule: string; words: PageWords }[]> {
  const schedules = await allocationSchedules(fyo);
  const mine = schedules.filter(
    (s) =>
      s.sourceType === toCome.type &&
      s.sourceName === toCome.source &&
      !s.sourceCancelled &&
      toCome
        .amount(s.kind === 'Prepaid Expense', s.balanceAccount)
        .isPositive()
  );
  if (!mine.length) return [];
  const effects = await returnEffects(fyo, schedules, Infinity, toCome);
  const out: { schedule: string; words: PageWords }[] = [];
  for (const s of mine) {
    const e = effects.get(s.name);
    if (!e || e.stopped) continue;
    const { posted: booked } = await bookedFor(fyo, s);
    const left = leftAt(fyo, e);
    if (!booked.gt(left)) continue;
    // Cancelling its allocations is right only where nothing else has moved
    // the account: it differs by what an earlier return left too much, or not
    // at all. An entry by hand may have taken these months back already, before
    // this return too; other documents can be on the account; and an earlier
    // return that stopped a schedule leaves open what was its own. So does
    // another source on the account, returned or cancelled before: its months
    // are in the same entries, and may be corrected by hand, which leaves no
    // difference to see.
    const was = s.returns ? booked.sub(leftAt(fyo, s.returns)) : fyo.pesa(0);
    const sure =
      !mine.some((m) => m.returns?.stopped) &&
      !schedules.some(
        (o) =>
          !mine.includes(o) &&
          o.balanceAccount === s.balanceAccount &&
          (o.returns || o.sourceCancelled)
      ) &&
      (await differsFor(fyo, s, toCome.name)).differs.eq(
        was.isPositive() ? was.neg() : fyo.pesa(0)
      );
    out.push({
      schedule: s.name,
      words: returnToComeWords(fyo, {
        schedule: s.name,
        booked,
        left,
        sure,
      }),
    });
  }
  return out;
}

/**
 * What of the source is in no schedule, for one that a newer one replaced;
 * null when a schedule on it is an opening: earlier months were booked
 * outside the schedules, and how much of the source they took isn't stored.
 */
async function outsideSchedules(
  fyo: Fyo,
  s: ScheduleRow
): Promise<Money | null> {
  const on = await sourceLeft(fyo, {
    type: s.sourceType,
    name: s.sourceName,
    account: s.balanceAccount,
    prepaid: s.kind === 'Prepaid Expense',
  });
  return !on || on.others.some((o) => o.openingDate) ? null : on.left;
}

interface SourceOn {
  type: string;
  name: string;
  account: string;
  prepaid: boolean;
}

/**
 * What a new schedule on this source and account may spread: what the source
 * posted there (`posted`), less its returns, less what stopped schedules on
 * it have booked and what the others spread (#283; without a return too
 * since issue 319).
 */
export async function leftForSchedule(
  fyo: Fyo,
  source: SourceOn,
  posted: Money
): Promise<{ left: Money; others: string[]; returned: boolean }> {
  const on = await sourceLeft(fyo, source, posted);
  return { ...on!, others: on!.others.map((s) => s.name) };
}

/**
 * Issue 319: a schedule's source and what is spread from it; null for one
 * brought in without a source, or whose source is cancelled or stopped.
 */
export async function sourceSpreadOf(
  fyo: Fyo,
  s: ScheduleRow
): Promise<SourceSpread | null> {
  if (!s.sourceName || s.sourceCancelled || s.returns?.stopped) return null;
  const on = {
    type: s.sourceType,
    account: s.balanceAccount,
    prepaid: s.kind === 'Prepaid Expense',
  };
  const posted = (await postedOn(fyo, { ...on, names: [s.sourceName] })).get(
    s.sourceName
  );
  if (!posted) return null;
  const at = (await sourceLeft(fyo, { ...on, name: s.sourceName }, posted))!;
  return {
    source: { schemaName: s.sourceType, name: s.sourceName },
    account: s.balanceAccount,
    has: at.has,
    spread: at.has.sub(at.left),
    returned: at.returned,
    schedules: at.others.map((o) => o.name),
    partOutside: at.others.some((o) => o.openingDate),
    above:
      at.left.isNegative() && at.others.length > 1 ? at.left.neg() : null,
  };
}

/**
 * Issue 319: what a schedule's entry of `date` has of an earlier financial
 * year; `booked`: what is booked for it already.
 */
export const earlierYearOf = (
  fyo: Fyo,
  s: Spread & Partial<Pick<ScheduleRow, 'sourceName' | 'sourceDate'>>,
  date: string,
  booked = fyo.pesa(0)
): Promise<EarlierYear | null> =>
  earlierYearAmount(
    fyo,
    date,
    s.startMonth,
    (end) => allocatedTo(fyo, s, end).sub(booked),
    s.sourceName && s.sourceDate
      ? { name: s.sourceName, date: s.sourceDate }
      : null
  );

/** The source less its returns and its schedules; null if it can't be told. */
async function sourceLeft(
  fyo: Fyo,
  source: SourceOn,
  /** What the source posted, for one that was never returned. */
  posted?: Money
): Promise<{
  left: Money;
  has: Money;
  others: ScheduleRow[];
  returned: boolean;
} | null> {
  const on =
    (await sourcesWithReturns(fyo, source.type, [source.name]))
      .get(source.name)
      ?.call(null, source.prepaid, source.account) ??
    (posted ? { posted, returns: [] } : null);
  if (!on) return null;
  const has = on.returns.reduce((a, r) => a.sub(r.amount), on.posted);
  let left = has;
  const others = (await allocationSchedules(fyo)).filter(
    (s) =>
      s.sourceType === source.type &&
      s.sourceName === source.name &&
      s.balanceAccount === source.account
  );
  for (const s of others)
    left = left.sub(
      s.returns?.stopped
        ? (await bookedFor(fyo, s)).posted
        : s.returns
        ? leftAt(fyo, s.returns)
        : s.total
    );
  return {
    left,
    has,
    others,
    returned: on.returns.some((r) => r.live && r.amount.isPositive()),
  };
}

/**
 * How far it is above its total, and the way back. Rounding alone (before
 * the total was a cap) passes it by less than half a minor unit a month; a
 * larger difference has another cause.
 */
function aboveTotalWords(
  fyo: Fyo,
  s: ScheduleRow,
  booked: Money,
  drafts: boolean
): Words {
  const above = booked.sub(s.total);
  const minorUnits = above.mul(String(10 ** decimals(fyo)));
  // Only a monthly amount rounded up can pass the total before the last month.
  const rounding =
    minorUnits.mul('2').lt(fyo.pesa(String(s.months))) &&
    monthlyAmount(fyo, s)
      .mul(String(s.months - 1))
      .gt(s.total);
  const a = (m: Money, l: 'en' | 'vi') => amountIn(fyo, m, l);
  const total = { en: a(s.total, 'en'), vi: a(s.total, 'vi') };
  return {
    en:
      `${s.name} has ${a(booked, 'en')} booked${
        drafts ? ' or in drafts' : ''
      }, ${a(above, 'en')} more than its total of ${
        total.en
      }, so nothing is drafted for it. ` +
      (rounding
        ? `The difference comes from rounding. To correct it, cancel its latest allocations${
            drafts ? ' (discard those still in draft)' : ''
          } until no more than ${
            total.en
          } is booked, then draft those months again. If those months are closed, leave it and tell your accountant.`
        : `Check its entries, cancel the one that is wrong${
            drafts ? ' (discard it if it is still a draft)' : ''
          }, and draft its month again. If that month is closed, leave it and tell your accountant.`),
    vi:
      `${s.name} đã ghi sổ${drafts ? ' hoặc lập nháp' : ''} ${a(
        booked,
        'vi'
      )}, nhiều hơn tổng số ${total.vi} là ${a(
        above,
        'vi'
      )}, nên không lập thêm phân bổ. ` +
      (rounding
        ? `Phần chênh lệch là do làm tròn. Để sửa, hãy hủy các bút toán phân bổ gần nhất của lịch này${
            drafts ? ' (bỏ các bản nháp nếu chưa ghi sổ)' : ''
          } cho đến khi số đã ghi không quá ${
            total.vi
          }, rồi lập lại phân bổ cho các tháng đó. Nếu các tháng đó đã khóa sổ, hãy để nguyên và báo cho kế toán.`
        : `Hãy kiểm tra các bút toán của lịch này, hủy bút toán bị sai${
            drafts ? ' (bỏ nếu còn là bản nháp)' : ''
          } rồi lập lại phân bổ cho tháng đó. Nếu tháng đó đã khóa sổ, hãy để nguyên và báo cho kế toán.`),
  };
}

/**
 * Drafts the month's allocations of every schedule as one journal entry
 * dated the month's end; null when nothing is due.
 */
export async function draftMonthlyAllocations(
  fyo: Fyo,
  month: string
): Promise<{
  month: string;
  date: string;
  lines: AllocationLine[];
  coveredLater: CoveredAllocation[];
  aboveTotal: AllocationAboveTotal[];
  sourceCancelled: CancelledSource[];
  returned: ReturnedSource[];
  /** Issue 319: the month is closed, so nothing is drafted for it. */
  closed: ClosedMonth | null;
  /** Issue 319: drafts in closed months, which hold back what this lacks. */
  closedDrafts: ClosedDraft[];
  /** Issue 319: schedules whose source is dated in a later month. */
  beforeSource: BeforeSource[];
  journalEntry: string | null;
}> {
  if (!/^\d{4}-\d{2}$/.test(month)) {
    throw new AllocationError(
      'VALIDATION_ERROR',
      `month "${month}" is not YYYY-MM`
    );
  }
  const date = monthEndOf(month);
  const closed = await closedMonth(fyo, month);
  if (closed)
    return {
      month,
      date,
      lines: [],
      coveredLater: [],
      aboveTotal: [],
      sourceCancelled: [],
      returned: [],
      closed,
      closedDrafts: [],
      beforeSource: [],
      journalEntry: null,
    };
  const schedules = await allocationSchedules(fyo);
  const lines: AllocationLine[] = [];
  const waiting: Parameters<typeof closedDrafts>[2] = [];
  const coveredLater: CoveredAllocation[] = [];
  const aboveTotal: AllocationAboveTotal[] = [];
  const sourceCancelled: CancelledSource[] = [];
  const returned: ReturnedSource[] = [];
  const early: BeforeSource[] = [];
  for (const s of schedules) {
    // Such a schedule is named in the months it covered, not in every month
    // after.
    const covers =
      monthsEnded(s.startMonth, s.months, date) > 0 &&
      monthsEnded(s.startMonth, s.months + 1, date) <= s.months;
    if (s.sourceCancelled) {
      if (covers) sourceCancelled.push(await cancelledSource(fyo, s));
      continue;
    }
    const back = await returnedSource(fyo, s, undefined, date);
    if (back) {
      if (covers || back.returns.some((x) => x.date.startsWith(month)))
        returned.push(back);
      if (back.state !== 'reduced') continue;
    }
    if (!s.openingDate && s.sourceDate.slice(0, 7) > month) {
      if (covers) early.push(beforeSource(month, s));
      continue;
    }
    const d = await allocationDue(fyo, s, date);
    for (const { entry, date: on, amount, submitted } of d.entries)
      if (!submitted && on <= date)
        waiting.push({ schedule: s.name, entry, date: on, amount });
    // Not `due` below 0: a cost booked early is that too, and is right.
    if (
      s.total.isNegative()
        ? d.bookedInAll.lt(s.total)
        : d.bookedInAll.gt(s.total)
    ) {
      aboveTotal.push({
        schedule: s.name,
        kind: s.kind,
        total: s.total,
        booked: d.bookedInAll,
        above: d.bookedInAll.sub(s.total),
        entries: d.entries,
        words: aboveTotalWords(
          fyo,
          s,
          d.bookedInAll,
          d.entries.some((e) => !e.submitted)
        ),
      });
      continue;
    }
    if (!d.due.isPositive()) continue;
    if (!d.missing.isPositive()) {
      coveredLater.push({
        schedule: s.name,
        kind: s.kind,
        due: d.due,
        over: d.missing.neg(),
        later: d.later,
        words: coveredLaterWords(fyo, s.name, month, d, 'allocation'),
      });
      continue;
    }
    const earlier = await earlierYearOf(fyo, s, date, d.booked);
    lines.push({
      schedule: s.name,
      kind: s.kind,
      amount: d.missing,
      allocatedToDate: d.schedule,
      bookedBefore: d.booked,
      ...(d.missing.lt(d.due)
        ? {
            partly: {
              due: d.due,
              later: d.later,
              words: partlyLaterWords(fyo, s.name, date, d, 'allocation'),
            },
          }
        : {}),
      ...(earlier ? { earlierYear: earlier } : {}),
    });
  }
  const held = await closedDrafts(fyo, month, waiting);
  if (!lines.length) {
    return {
      month,
      date,
      lines,
      coveredLater,
      aboveTotal,
      sourceCancelled,
      returned,
      closed: null,
      closedDrafts: held,
      beforeSource: early,
      journalEntry: null,
    };
  }
  const byName = new Map(schedules.map((s) => [s.name, s]));
  const zero = fyo.pesa(0);
  const rows: DocValueMap[] = [];
  for (const l of lines) {
    const s = byName.get(l.schedule)!;
    const [debit, credit] =
      s.kind === 'Prepaid Expense'
        ? [s.targetAccount, s.balanceAccount]
        : [s.balanceAccount, s.targetAccount];
    rows.push(
      {
        account: debit,
        debit: l.amount,
        credit: zero,
        allocationSchedule: s.name,
      },
      {
        account: credit,
        debit: zero,
        credit: l.amount,
        allocationSchedule: s.name,
      }
    );
  }
  const entry = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate(date),
    // Task lr1: the remark in the company's language; en1: and its English
    // copy.
    ...remarkPair(fyo, (language) =>
      language === 'en'
        ? `Allocations for ${month} (${lines.length} schedule${
            lines.length === 1 ? '' : 's'
          })`
        : REMARK_WORDS.allocations[language](
            remarkMonth(language, month),
            lines.length
          )
    ),
    accounts: rows,
  } as DocValueMap);
  await entry.sync();
  return {
    month,
    date,
    lines,
    coveredLater,
    aboveTotal,
    sourceCancelled,
    returned,
    closed: null,
    closedDrafts: held,
    beforeSource: early,
    journalEntry: entry.name!,
  };
}

export interface ScheduleState {
  schedule: ScheduleRow;
  monthly: Money;
  allocatedToDate: Money;
  posted: Money;
  remaining: Money;
  monthsEnded: number;
}

/** Each schedule as at `asOf`, and how they tie to the ledger. */
export async function allocationStates(
  fyo: Fyo,
  asOf: string,
  /** False: `withoutSchedule` isn't read, for a caller that has no use for it. */
  nameOthers = true
): Promise<{
  schedules: ScheduleState[];
  ledger: { account: string; balance: Money; remaining: Money }[];
  ties: boolean;
  sourceCancelled: CancelledSource[];
  returned: ReturnedSource[];
  /** #255: a balance in advance that no schedule here covers. */
  withoutSchedule: AccountWithoutSchedule[];
  /** #319: posted bills no schedule spreads; empty without `nameOthers`. */
  billsWithoutSchedule: BillWithoutSchedule[];
  /** #319: posted invoices on income in advance that no schedule spreads. */
  invoicesWithoutSchedule: BillWithoutSchedule[];
  /** #319, Vietnam: what customers haven't paid of such income. */
  unpaidDeferred: UnpaidDeferred[];
  /** #319: schedules that together spread more than their source has. */
  aboveSource: (SourceSpread & { words: PageWords })[];
}> {
  const states: ScheduleState[] = [];
  /** Brought in with an opening after `asOf`. */
  const later: (ScheduleRow & { openingDate: string })[] = [];
  const sourceCancelled: CancelledSource[] = [];
  const returned: ReturnedSource[] = [];
  // The accounts of schedules with a cancelled source: still compared, as
  // months booked by hand (naming no schedule) may be left on them.
  const left = new Map<string, AllocationKind>();
  for (const s of await allocationSchedules(fyo)) {
    // A schedule exists from its opening date (brought in part-way) or
    // its source's date: before that it is not in the states nor the tie,
    // so an opening is checked only against what the ledger held then
    // (verifier-2 r16).
    const from = s.openingDate ?? s.sourceDate;
    if (from && asOf < from) {
      const { openingDate } = s;
      if (openingDate && !s.sourceCancelled) later.push({ ...s, openingDate });
      continue;
    }
    if (s.sourceCancelled) {
      const x = await cancelledSource(fyo, s, asOf);
      sourceCancelled.push(x);
      left.set(s.balanceAccount, s.kind);
      continue;
    }
    // #283: it took over from one a return stopped, and counts from then.
    if (s.returns?.from && asOf < s.returns.from) continue;
    const b = await bookedFor(fyo, s, asOf);
    const back = await returnedSource(fyo, s, asOf);
    if (back) returned.push(back);
    const stopped = back?.state === 'stopped';
    // After a return never below 0: what is booked past what is left is not
    // expected on the account. A stopped one still held, on that date, the
    // months it posted later (its return can be backdated).
    const rest = (
      stopped
        ? (await bookedFor(fyo, s)).posted
        : s.returns
        ? leftAt(fyo, s.returns, asOf)
        : s.total
    ).sub(b.posted);
    states.push({
      schedule: s,
      monthly: stopped ? fyo.pesa(0) : monthlyAmount(fyo, s, asOf),
      allocatedToDate: stopped ? b.posted : allocatedTo(fyo, s, asOf, asOf),
      posted: b.posted,
      remaining: back && rest.isNegative() ? fyo.pesa(0) : rest,
      monthsEnded: monthsEnded(s.startMonth, s.months, asOf),
    });
  }
  const accounts = [
    ...new Set([
      ...states.map((s) => s.schedule.balanceAccount),
      ...left.keys(),
    ]),
  ].sort();
  const ledger: { account: string; balance: Money; remaining: Money }[] = [];
  for (const account of accounts) {
    const net = await balanceWithBookStart(fyo, account, asOf);
    const on = states.filter((s) => s.schedule.balanceAccount === account);
    // A prepaid account is debit-normal, a deferred one credit-normal.
    const balance =
      (on[0]?.schedule.kind ?? left.get(account)) === 'Deferred Revenue'
        ? net.neg()
        : net;
    if (!on.length && balance.isZero()) continue;
    const remaining = on.reduce((a, s) => a.add(s.remaining), fyo.pesa(0));
    ledger.push({ account, balance, remaining });
  }
  const withoutSchedule = nameOthers
    ? await accountsWithoutSchedule(fyo, asOf, accounts, later)
    : [];
  const aboveSource: (SourceSpread & { words: PageWords })[] = [];
  if (nameOthers)
    for (const { schedule } of states) {
      if (aboveSource.some((x) => x.schedules.includes(schedule.name)))
        continue;
      const x = await sourceSpreadOf(fyo, schedule);
      if (x?.above) aboveSource.push({ ...x, words: aboveSourceWords(fyo, x) });
    }
  const unspread = async (
    kind: AllocationKind,
    type: ModelNameEnum.PurchaseInvoice | ModelNameEnum.SalesInvoice
  ) =>
    sourcesWithoutSchedule(
        fyo,
        type,
        asOf,
        [
          ...ledger
            .filter(({ account }) =>
              states.some(
                ({ schedule: s }) =>
                  s.balanceAccount === account && s.kind === kind
              )
            )
            .map((l) => ({
              account: l.account,
              beyond: l.balance.sub(l.remaining),
            })),
          ...withoutSchedule
            .filter(
              (x) => x.kind === kind && x.reason === 'NO_SCHEDULE'
            )
            .map((x) => ({ account: x.account, beyond: x.balance })),
        ],
        await allocationSchedules(fyo)
      );
  const bills = nameOthers
    ? await unspread('Prepaid Expense', ModelNameEnum.PurchaseInvoice)
    : [];
  const invoices = nameOthers
    ? await unspread('Deferred Revenue', ModelNameEnum.SalesInvoice)
    : [];
  const unpaidDeferred =
    nameOthers && isVietnamCompany(fyo)
      ? await unpaidOf(fyo, asOf, states, invoices)
      : [];
  return {
    sourceCancelled,
    returned,
    billsWithoutSchedule: bills,
    invoicesWithoutSchedule: invoices,
    unpaidDeferred,
    aboveSource,
    schedules: states,
    ledger,
    withoutSchedule,
    ties:
      !withoutSchedule.length && ledger.every((l) => l.balance.eq(l.remaining)),
  };
}

/** What is still there from each invoice, for unpaidOnDeferred. */
async function unpaidOf(
  fyo: Fyo,
  asOf: string,
  states: ScheduleState[],
  without: BillWithoutSchedule[]
): Promise<UnpaidDeferred[]> {
  const type = ModelNameEnum.SalesInvoice;
  const still = new Map<
    string,
    { invoice: string; account: string; still: Money }
  >();
  for (const { schedule: s, remaining } of states) {
    if (s.sourceType !== type || !s.sourceName || s.kind !== 'Deferred Revenue')
      continue;
    const key = JSON.stringify([s.sourceName, s.balanceAccount]);
    let x = still.get(key);
    if (!x) {
      const spread = await sourceSpreadOf(fyo, s);
      const rest =
        spread && !spread.partOutside ? spread.has.sub(spread.spread) : null;
      x = {
        invoice: s.sourceName,
        account: s.balanceAccount,
        still: rest?.isPositive() ? rest : fyo.pesa(0),
      };
      still.set(key, x);
    }
    x.still = x.still.add(remaining);
  }
  const all = [
    ...still.values(),
    ...without.map((b) => ({
      invoice: b.name,
      account: b.account,
      still: b.amount,
    })),
  ];
  const on = [];
  for (const account of new Set(all.map((x) => x.account))) {
    const mine = all.filter((x) => x.account === account);
    const put = await postedOn(fyo, {
      type,
      names: mine.map((x) => x.invoice),
      account,
      prepaid: false,
    });
    for (const x of mine)
      on.push({ ...x, put: put.get(x.invoice) ?? fyo.pesa(0) });
  }
  return unpaidOnDeferred(fyo, asOf, on);
}

/** An opening let in only because of months still posted (#282, #283). */
export interface OpeningAllowance {
  /** What the account is short of, as at `asOf`. */
  amount: Money;
  asOf: string;
  /** The schedules those months were posted for. */
  schedules: string[];
  words: Words;
}

/**
 * A schedule brought in part-way must already be in the ledger as at its
 * opening date (OPENING_NOT_IN_LEDGER): its remaining within the balance
 * account's balance (debit for a prepaid account, credit for a deferred
 * one), beyond what the schedules registered there as at that date
 * still hold. Nothing is posted for it.
 *
 * Task vn10: as for a fixed asset, the day before the books start holds
 * what their Opening Entries bring in, and the openings already registered
 * at a later date are checked at theirs too.
 */
export async function assertOpeningInLedger(
  fyo: Fyo,
  input: {
    code: string;
    kind: AllocationKind;
    openingDate: string;
    total: Money;
    balanceAccount: string;
  }
): Promise<OpeningAllowance | null> {
  const later = (await allocationSchedules(fyo))
    .filter(
      (s) =>
        s.balanceAccount === input.balanceAccount &&
        s.openingDate &&
        s.openingDate > input.openingDate
    )
    .map((s) => s.openingDate!);
  let most: OpeningAllowance | null = null;
  for (const asOf of [input.openingDate, ...new Set(later.sort())]) {
    const at = await assertHeldAsAt(fyo, input, asOf);
    if (at && !(most && most.amount.gte(at.amount))) most = at;
  }
  return most;
}

/** assertOpeningInLedger at one date. */
async function assertHeldAsAt(
  fyo: Fyo,
  input: Parameters<typeof assertOpeningInLedger>[1],
  asOf: string
): Promise<OpeningAllowance | null> {
  const states = await allocationStates(fyo, asOf, false);
  const all = states.schedules
    .filter((s) => s.schedule.balanceAccount === input.balanceAccount)
    .reduce((a, s) => a.add(s.remaining), fyo.pesa(0))
    .add(input.total);
  // What is still posted but took from the account what it never got, which
  // isn't the opening's fault: for a cancelled source (#282), and past what
  // a return left (#283).
  const over = [
    ...states.sourceCancelled.map((s) => ({ ...s, above: s.posted })),
    ...states.returned
      .filter((s) => s.state === 'too-much-booked')
      .map((s) => ({ ...s, above: s.posted.sub(s.left) })),
  ].filter(
    (s) => s.balanceAccount === input.balanceAccount && !s.above.isZero()
  );
  const registered = over.reduce((a, s) => a.sub(s.above), all);
  const net = await balanceWithBookStart(fyo, input.balanceAccount, asOf);
  const balance = input.kind === 'Deferred Revenue' ? net.neg() : net;
  if (registered.gt(balance)) {
    throw new AllocationError(
      'OPENING_NOT_IN_LEDGER',
      `${input.code}: as at ${asOf}, ${input.balanceAccount} ` +
        `holds ${balance.round(decimals(fyo))}, less than the schedules ` +
        `registered on it would hold with this one (${registered.round(
          decimals(fyo)
        )}). Bring in only what the ledger already has; nothing is posted ` +
        'for an opening.'
    );
  }
  const amount = all.sub(balance);
  if (!over.length || !amount.isPositive()) return null;
  return {
    amount,
    asOf,
    schedules: over.map((s) => s.schedule),
    words: allowanceWords(fyo, input, asOf, amount, over),
  };
}

function allowanceWords(
  fyo: Fyo,
  x: { code: string; balanceAccount: string },
  asOf: string,
  amount: Money,
  over: { schedule: string }[]
): Words {
  const names = over.map((s) => s.schedule).join(', ');
  const [en, vi] = [amountIn(fyo, amount, 'en'), amountIn(fyo, amount, 'vi')];
  return {
    en: `On ${dayIn(asOf, 'en')}, ${
      x.balanceAccount
    } holds ${en} less than its schedules need with ${
      x.code
    }. Pacioli let it in because months still posted for ${names} may have to be taken back. If journal entries have already taken them back, ${
      x.code
    }'s total is ${en} too high: tell your accountant before you approve its months.`,
    vi: `Tại ngày ${dayIn(asOf, 'vi')}, ${
      x.balanceAccount
    } đang giữ ít hơn ${vi} so với số các lịch phân bổ cần khi có ${
      x.code
    }. Pacioli vẫn cho lập lịch này vì các tháng đã ghi sổ cho ${names} có thể còn phải ghi giảm lại. Nếu đã có bút toán ghi giảm lại các tháng đó, tổng của ${
      x.code
    } đang cao hơn ${vi} so với thực tế: hãy báo kế toán trước khi duyệt các tháng của lịch này.`,
  };
}

/** A line naming a schedule is on its balance or target account. */
export async function validateAllocationLines(entry: {
  fyo: Fyo;
  name?: string | null;
  accounts?: unknown;
}): Promise<void> {
  const lines = ((entry.accounts as Record<string, unknown>[]) ?? []).filter(
    (l) => l.allocationSchedule
  );
  if (!lines.length) {
    return;
  }
  const byName = new Map(
    (await allocationSchedules(entry.fyo)).map((s) => [s.name, s])
  );
  for (const l of lines) {
    const s = byName.get(String(l.allocationSchedule));
    if (!s) {
      throw new AllocationError(
        'NOT_FOUND',
        `${entry.name ?? 'Journal entry'}: allocation schedule "${String(
          l.allocationSchedule
        )}" does not exist`
      );
    }
    if (![s.balanceAccount, s.targetAccount].includes(String(l.account))) {
      throw new AllocationError(
        'ALLOCATION_ACCOUNT',
        `${entry.name ?? 'Journal entry'}: a line naming ${
          s.name
        } is on ${String(l.account)}; it must be on ${s.balanceAccount} or ${
          s.targetAccount
        }`
      );
    }
  }
}

/**
 * Task al1 (#282): refuses posting an entry that books for a schedule whose
 * source is cancelled (ALLOCATION_SOURCE_CANCELLED), approved or not. One
 * that takes back what was booked for it is let through.
 */
export async function assertAllocationSourcesLive(entry: {
  fyo: Fyo;
  schemaName: string;
  name?: string | null;
  accounts?: unknown;
}): Promise<void> {
  if (entry.schemaName !== ModelNameEnum.JournalEntry) return;
  const lines = ((entry.accounts as Record<string, unknown>[]) ?? []).filter(
    (l) => l.allocationSchedule
  );
  if (!lines.length) return;
  const { fyo } = entry;
  for (const s of await allocationSchedules(fyo)) {
    if (!s.sourceCancelled && !s.returns) continue;
    const net = lines
      .filter(
        (l) => l.allocationSchedule === s.name && l.account === s.targetAccount
      )
      .reduce(
        (a, l) => a.add(money(fyo, l.debit)).sub(money(fyo, l.credit)),
        fyo.pesa(0)
      );
    const booked = s.kind === 'Prepaid Expense' ? net : net.neg();
    if (!booked.isPositive()) continue;
    if (!s.sourceCancelled) {
      await assertWithinReturns(fyo, s, booked);
      continue;
    }
    throw new AllocationError(
      'ALLOCATION_SOURCE_CANCELLED',
      `it books an allocation for ${s.name}, but ${s.sourceName}, which ` +
        `${s.name} spreads, is cancelled. Discard this draft. If it is a ` +
        `month's allocations, draft the month again: every other schedule ` +
        `is drafted, without ${s.name}.`
    );
  }
}

/**
 * Task al1 (#283): refuses posting `booking` for a schedule its source's
 * return stopped, or past what the returns leave (no later month would
 * correct it): ALLOCATION_SOURCE_RETURNED.
 */
async function assertWithinReturns(
  fyo: Fyo,
  s: ScheduleRow,
  booking: Money
): Promise<void> {
  const back = await returnedSource(fyo, s);
  if (!back) return;
  const after = (await bookedFor(fyo, s)).posted.add(booking);
  if (back.state !== 'stopped' && !after.gt(back.left)) return;
  const names = back.returns.map((r) => r.name).join(', ');
  throw new AllocationError(
    'ALLOCATION_SOURCE_RETURNED',
    back.state === 'stopped'
      ? `it books an allocation for ${s.name}, which has stopped since ` +
        `${names} returned part of ${s.sourceName}. Discard this draft. If ` +
        `it is a month's allocations, draft the month again: every other ` +
        `schedule is drafted, without ${s.name}.`
      : `it takes ${s.name} to ${after.round(decimals(fyo))}, more than the ` +
        `${back.left.round(decimals(fyo))} left after ${names} returned ` +
        `part or all of ${s.sourceName}. Discard this draft. If it is a ` +
        `month's allocations, draft the month again: ${s.name} gets only ` +
        `what is left.`
  );
}

/**
 * Refuses cancelling a document that a schedule spreads while allocations
 * of that schedule are posted (ALLOCATIONS_POSTED).
 */
export async function assertNoPostedAllocations(doc: Doc): Promise<void> {
  if (!doc.name) {
    return;
  }
  const schedules = (await allocationSchedules(doc.fyo)).filter(
    (s) => s.sourceType === doc.schemaName && s.sourceName === doc.name
  );
  for (const s of schedules) {
    const b = await bookedFor(doc.fyo, s);
    if (b.postedEntries.length) {
      throw new AllocationError(
        'ALLOCATIONS_POSTED',
        `${doc.schemaName} ${doc.name} is spread by schedule ${
          s.name
        }, whose allocations ${b.postedEntries.join(
          ', '
        )} are posted: cancel them first.`
      );
    }
  }
}
