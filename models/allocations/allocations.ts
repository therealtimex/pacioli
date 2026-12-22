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
import { Words, amountIn } from 'models/fixedAssets/reconciliation';
import { balanceWithBookStart } from 'models/openings/bookStart';
import {
  MonthRoom,
  ScheduleEntry,
  entriesAfter,
  monthEndOf,
  monthRoom,
} from 'models/schedules/monthRoom';
import { ModelNameEnum } from 'models/types';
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

/** The monthly amount; the last month takes the rest. */
export function monthlyAmount(fyo: Fyo, s: ScheduleRow): Money {
  return roundHalfAwayFromZero(s.total.div(String(s.months)), decimals(fyo));
}

/** Allocated by the schedule to `date`: never more than its total. */
export function allocatedTo(fyo: Fyo, s: ScheduleRow, date: string): Money {
  const k = monthsEnded(s.startMonth, s.months, date);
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
  return rows
    .map((r) => ({
      name: String(r.name),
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
  /** Empty once what they posted is taken back in full. */
  postedEntries: string[];
  words: Words;
}

async function cancelledSource(
  fyo: Fyo,
  s: ScheduleRow,
  asOf?: string
): Promise<CancelledSource> {
  const b = await bookedFor(fyo, s, asOf);
  // Taken back in full, at whatever date: nothing is left to cancel.
  const all = asOf ? (await bookedFor(fyo, s)).posted : b.posted;
  const postedEntries = all.isZero() ? [] : b.postedEntries;
  const posted = postedEntries.join(', ');
  const drafts = b.draftEntries.join(', ');
  const several = b.draftEntries.length > 1;
  const draftWords = {
    en: several
      ? ` These drafts can't be posted: ${drafts}. Discard them and draft those months again: ${s.name} is left out.`
      : ` The draft ${drafts} can't be posted. Discard it and draft that month again: ${s.name} is left out.`,
    vi: several
      ? ` Không thể ghi sổ các bản nháp: ${drafts}. Hãy bỏ các bản nháp này rồi lập lại phân bổ các tháng đó, không gồm ${s.name}.`
      : ` Không thể ghi sổ bản nháp ${drafts}. Hãy bỏ bản nháp này rồi lập lại phân bổ tháng đó, không gồm ${s.name}.`,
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
        (posted
          ? ` Its allocations ${posted} are still posted: ask your accountant to cancel them, then draft those months again so that the other schedules get theirs.`
          : '') +
        (drafts ? draftWords.en : '') +
        ' If the document was made again, ask your agent to set up a new schedule for the new one.',
      vi:
        `Không lập phân bổ cho ${s.name}: chứng từ gốc ${s.sourceName} đã bị hủy.` +
        (posted
          ? ` Các bút toán phân bổ ${posted} vẫn còn trên sổ: hãy nhờ kế toán hủy, rồi lập lại phân bổ các tháng đó cho những lịch còn lại.`
          : '') +
        (drafts ? draftWords.vi : '') +
        ' Nếu đã lập lại chứng từ, hãy nhờ trợ lý lập lịch phân bổ mới cho chứng từ mới.',
    },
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
  journalEntry: string | null;
}> {
  if (!/^\d{4}-\d{2}$/.test(month)) {
    throw new AllocationError(
      'VALIDATION_ERROR',
      `month "${month}" is not YYYY-MM`
    );
  }
  const date = monthEndOf(month);
  const schedules = await allocationSchedules(fyo);
  const lines: AllocationLine[] = [];
  const coveredLater: CoveredAllocation[] = [];
  const aboveTotal: AllocationAboveTotal[] = [];
  const sourceCancelled: CancelledSource[] = [];
  for (const s of schedules) {
    if (s.sourceCancelled) {
      // Named in the months it covered, not in every month after.
      const ended = monthsEnded(s.startMonth, s.months, date);
      const last = monthsEnded(s.startMonth, s.months + 1, date) > s.months;
      if (ended > 0 && !last)
        sourceCancelled.push(await cancelledSource(fyo, s));
      continue;
    }
    const d = await allocationDue(fyo, s, date);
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
    });
  }
  if (!lines.length) {
    return {
      month,
      date,
      lines,
      coveredLater,
      aboveTotal,
      sourceCancelled,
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
  asOf: string
): Promise<{
  schedules: ScheduleState[];
  ledger: { account: string; balance: Money; remaining: Money }[];
  ties: boolean;
  sourceCancelled: CancelledSource[];
}> {
  const states: ScheduleState[] = [];
  const sourceCancelled: CancelledSource[] = [];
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
      continue;
    }
    if (s.sourceCancelled) {
      const x = await cancelledSource(fyo, s, asOf);
      sourceCancelled.push(x);
      left.set(s.balanceAccount, s.kind);
      continue;
    }
    const b = await bookedFor(fyo, s, asOf);
    states.push({
      schedule: s,
      monthly: monthlyAmount(fyo, s),
      allocatedToDate: allocatedTo(fyo, s, asOf),
      posted: b.posted,
      remaining: s.total.sub(b.posted),
      monthsEnded: monthsEnded(s.startMonth, s.months, asOf),
    });
  }
  const accounts = [
    ...new Set([
      ...states.map((s) => s.schedule.balanceAccount),
      ...left.keys(),
    ]),
  ].sort();
  const ledger = [];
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
  return {
    sourceCancelled,
    schedules: states,
    ledger,
    ties: ledger.every((l) => l.balance.eq(l.remaining)),
  };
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
): Promise<void> {
  const later = (await allocationSchedules(fyo))
    .filter(
      (s) =>
        s.balanceAccount === input.balanceAccount &&
        s.openingDate &&
        s.openingDate > input.openingDate
    )
    .map((s) => s.openingDate!);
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
  const states = await allocationStates(fyo, asOf);
  const registered = states.schedules
    .filter((s) => s.schedule.balanceAccount === input.balanceAccount)
    .reduce((a, s) => a.add(s.remaining), fyo.pesa(0))
    .add(input.total)
    // #282: months still posted for a cancelled source took from the
    // account what it never got; that is not the opening's fault.
    .sub(
      states.sourceCancelled
        .filter((s) => s.balanceAccount === input.balanceAccount)
        .reduce((a, s) => a.add(s.posted), fyo.pesa(0))
    );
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
    if (!s.sourceCancelled) continue;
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
