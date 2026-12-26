/**
 * Pacioli (#38): prepaid expense and deferred revenue schedules through the
 * agent tools. The schedule and its allocations are the core's
 * (models/allocations/allocations.ts). A schedule is master data and posts
 * nothing; each month's allocations are drafted for approval.
 */
import { Fyo } from 'fyo';
import {
  AllocationError,
  CancelledSource,
  allocationSchedules,
  allocationStates,
  OpeningAllowance,
  assertOpeningInLedger,
  draftMonthlyAllocations,
  earlierYearOf,
  leftForSchedule,
  monthsEnded,
  ReturnedSource,
} from 'models/allocations/allocations';
import type { AccountWithoutSchedule } from 'models/allocations/accountsWithoutSchedule';
import {
  severalYearsWords,
  unpaidWords,
  usAheadWords,
} from 'models/allocations/deferredWords';
import type { UnpaidDeferred } from 'models/allocations/unpaidDeferred';
import { firstOpenMonth } from 'models/allocations/closedMonths';
import {
  BillWithoutSchedule,
  SourceSpread,
  postedOn,
} from 'models/allocations/sourceSpread';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { getPeriodLock } from 'models/closing/periodLock';
import { companyToday } from 'models/companyTimeZone';
import { fiscalYearOf } from 'models/fiscalYear';
import { isMonthEnd } from 'models/fixedAssets/fixedAssets';
import { amountIn } from 'models/fixedAssets/reconciliation';
import { monthEndOf } from 'models/schedules/monthRoom';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { toCalendarDate } from 'utils/dates';
import { deferredTaxNote } from '../deferredTax';
import { AgentToolError, fieldError } from '../errors';
import { laterFacts } from '../fixedAssetDraftWarnings';
import { loadDoc, loadRaw, serializeJournalEntry } from '../helpers';
import { accountRows, resolveAccount } from '../ledgerAccounts';
import { moneyToString } from '../money';
import { InferShape, s, writeFields } from '../spec';
import { ReadTool, WriteTool } from '../types';

const SCHEDULE = ModelNameEnum.AllocationSchedule;
const JOURNAL_ENTRY = ModelNameEnum.JournalEntry;

function toolError(e: unknown): never {
  if (e instanceof AllocationError) {
    const code =
      e.code === 'NOT_FOUND'
        ? 'NOT_FOUND'
        : e.code === 'VALIDATION_ERROR'
        ? 'VALIDATION_ERROR'
        : 'BUSINESS_RULE_VIOLATION';
    throw new AgentToolError(code, e.message, { allocationCode: e.code });
  }
  throw e;
}

/** The month after a YYYY-MM month. */
function nextMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

const monthSpec = (description: string) =>
  s.string({
    min: 7,
    max: 7,
    pattern: /^\d{4}-\d{2}$/,
    patternHint: 'YYYY-MM',
    description,
  });

const createInput = s.object({
  ...writeFields,
  code: s.string({
    max: 140,
    description: 'Schedule code, unique (e.g. "CPTT-2026-01").',
  }),
  kind: s.enum(
    ['Prepaid Expense', 'Deferred Revenue'] as const,
    'Prepaid Expense (a cost paid in advance, on an asset account such as TT133 242) or Deferred Revenue (income received in advance, on a liability account such as TT133 3387).'
  ),
  sourceType: s.optional(
    s.enum(
      ['PurchaseInvoice', 'SalesInvoice', 'JournalEntry'] as const,
      'The posted document that put the amount on the balance account. Required unless openingDate is given.'
    )
  ),
  sourceName: s.optional(
    s.string({
      max: 140,
      description: 'Its name, e.g. "PINV-1001".',
    })
  ),
  openingDate: s.optional(
    s.date(
      "A balance brought in part-way, its earlier months already allocated in the ledger: the month end it is as at, YYYY-MM-DD. Then total is the remaining amount and months the remaining months, from the month after (startMonth's default); the source is optional. Nothing is posted for it."
    )
  ),
  balanceAccount: s.string({
    max: 200,
    description:
      'The prepaid (Asset) or deferred revenue (Liability) account the source posted the amount to.',
  }),
  targetAccount: s.string({
    max: 200,
    description:
      'The expense (for a prepaid expense) or income (for deferred revenue) account each month takes it to.',
  }),
  months: s.int({
    min: 1,
    max: 600,
    description: 'Number of months it covers.',
  }),
  startMonth: s.optional(
    monthSpec("The first month, YYYY-MM (default: the source's month).")
  ),
  total: s.optional(
    s.money({
      positive: true,
      description:
        'The amount to spread (default: what the source posted to the balance account; at most that, and at most what other schedules on it leave). With openingDate: the remaining amount, required.',
    })
  ),
  earlierYear: s.optional(
    s.enum(
      ['thisYear'] as const,
      "Issue 319: only after a refusal with reason EARLIER_YEAR_CLOSED or EARLIER_YEAR_BEFORE_SOURCE, and only as the Human answered: the earlier year's part goes into this year's months. Never your own choice."
    )
  ),
});

/**
 * A schedule as get_allocation_schedules has it today. One that starts later
 * (its source, opening or the return it took over from is dated after today)
 * as at that day, since the list doesn't have it before.
 */
async function scheduleOut(fyo: Fyo, name: string) {
  const s = (await allocationSchedules(fyo)).find((x) => x.name === name);
  const asOf = [
    await companyToday(fyo),
    s?.openingDate ?? s?.sourceDate ?? '',
    s?.returns?.from ?? '',
  ].reduce((a, b) => (b > a ? b : a));
  const { schedules } = await allocationStates(fyo, asOf, false);
  const st = schedules.find((x) => x.schedule.name === name);
  return st ? { asOf, ...stateOut(st) } : null;
}

function stateOut(
  st: Awaited<ReturnType<typeof allocationStates>>['schedules'][number]
) {
  const sc = st.schedule;
  return {
    schedule: sc.name,
    kind: sc.kind,
    source: sc.sourceName
      ? { schemaName: sc.sourceType, name: sc.sourceName }
      : null,
    openingDate: sc.openingDate,
    total: moneyToString(sc.total),
    startMonth: sc.startMonth,
    months: sc.months,
    monthly: moneyToString(st.monthly),
    balanceAccount: sc.balanceAccount,
    targetAccount: sc.targetAccount,
    monthsEnded: st.monthsEnded,
    scheduledToDate: moneyToString(st.allocatedToDate),
    posted: moneyToString(st.posted),
    remaining: moneyToString(st.remaining),
  };
}

/**
 * Issue 319: refuses a schedule whose first months are in an earlier
 * financial year that is closed, or that ended before its source. The other
 * way it names works for a source of either year: the same source, with what
 * is left.
 */
async function assertEarlierYear(
  fyo: Fyo,
  x: {
    prepaid: boolean;
    spread: { startMonth: string; months: number; total: Money };
    source: { name: string; date: string } | null;
  }
): Promise<void> {
  const { spread, source } = x;
  const { lockDate } = await getPeriodLock(fyo);
  const on = async (month: string) =>
    earlierYearOf(
      fyo,
      { ...spread, sourceName: source?.name, sourceDate: source?.date },
      monthEndOf(month)
    );
  const closed = lockDate ? await on(firstOpenMonth(lockDate)) : null;
  const ended = source ? await on(source.date.slice(0, 7)) : null;
  const earlier =
    closed?.closed && !ended?.amount.gt(closed.amount) ? closed : ended;
  if (!earlier) return;
  const { end } = earlier.year;
  const left = spread.months - monthsEnded(spread.startMonth, spread.months, end);
  const rest = spread.total.sub(earlier.amount);
  const next = `${Number(end.slice(0, 4)) + (end.slice(5, 7) === '12' ? 1 : 0)}-${String(
    (Number(end.slice(5, 7)) % 12) + 1
  ).padStart(2, '0')}`;
  const amount = amountIn(fyo, earlier.amount, 'en');
  const kind = x.prepaid ? 'costs' : 'income';
  throw new AgentToolError(
    'VALIDATION_ERROR',
    [
      earlier.closed
        ? `${amount} of this belongs to ${earlier.name.en}, which is closed. Ask the Human, who asks the accountant.`
        : `${amount} of this belongs to ${earlier.name.en}, before ${
            source!.name
          } (${source!.date}). Ask the Human, who asks the accountant: it may have to be booked in ${
            earlier.name.en
          } as ${
            x.prepaid
              ? 'an accrued cost (335 in Vietnam)'
              : 'income earned but not invoiced yet'
          }.`,
      `If it is small enough for this year's ${kind}, say so with earlierYear: "thisYear".`,
      earlier.closed
        ? "If not, the accountant books it to earlier years' profit first (4211 in Vietnam)."
        : `If not, the accountant books it in ${earlier.name.en} (${
            x.prepaid
              ? 'debit the cost, credit 335 in Vietnam'
              : 'debit the customer, credit the income'
          }) and takes it off again in ${source!.date.slice(0, 7)}, ${
            source!.name
          }'s month (${
            x.prepaid
              ? 'debit 335, credit 242'
              : 'debit 3387 in Vietnam, credit the customer'
          }).`,
      ...(left > 0 && rest.isPositive()
        ? [
            `Then make the schedule for the rest, with the same source: total ${moneyToString(
              rest
            )}, months ${left}, startMonth ${next}.`,
          ]
        : []),
    ].join(' '),
    {
      field: 'startMonth',
      reason: earlier.closed
        ? 'EARLIER_YEAR_CLOSED'
        : 'EARLIER_YEAR_BEFORE_SOURCE',
      amount: moneyToString(earlier.amount),
      yearEnd: end,
      ...(left > 0 && rest.isPositive()
        ? {
            rest: {
              total: moneyToString(rest),
              months: left,
              startMonth: next,
            },
          }
        : {}),
    }
  );
}

export const createAllocationScheduleTool: WriteTool = {
  name: 'create_allocation_schedule',
  kind: 'write',
  description:
    'Create a schedule that spreads a prepaid expense or deferred revenue over the months it covers (#38), linked to the posted document that put the amount on the balance account. Each month takes total / months rounded to the minor unit, and the last month the rest. Master data: posts nothing; create_draft_allocations drafts each month for approval. A balance whose earlier months were allocated before the schedule was registered (e.g. by hand) is brought in part-way: openingDate (a month end), total = the remaining amount, months = the remaining months; the source is then optional, nothing is posted, and it is refused (BUSINESS_RULE_VIOLATION, allocationCode OPENING_NOT_IN_LEDGER) when the balance account does not already hold it as at openingDate. One exception: months still posted for a schedule whose source was cancelled, or past what a return left, are allowed for, as the account may still get them back. Then `openingAllowance` gives the amount, the schedules and words for the owner: repeat them. So on such an account, first ask whether journal entries have already taken those months back, and bring in only what is really left. Refused (VALIDATION_ERROR) for a source not posted, a total above what the source posted to the balance account, or accounts of the wrong kind (prepaid: an Asset balance account and an Expense target; deferred: a Liability balance account and an Income target). A source returned in all or part (#283): total defaults to what is left of it; when another schedule already spreads the same source, total and startMonth are required (ask the owner); a total above what is left, or a source with nothing left, is refused. Without a return, too, the schedules on one source never spread more than it posted (#319): total is required when another one already spreads some of it. Refused with reason EARLIER_YEAR_CLOSED when its first months belong to an earlier financial year that is closed, or EARLIER_YEAR_BEFORE_SOURCE when that year ended before the source, with the amount and both ways on (`rest`: the schedule for what is left): the Human asks the accountant, and `earlierYear` is only for their answer. Closed months of the same year are caught up in the first open month. The months, the first month and the cost account are the Human\'s, from the contract: never guess them. Income (#319): `incomeTaxNotes`, when there are any, are sentences on tax in en, vi and pl (Vietnam: the company pays tax by revenue, or does so from a day within these months, or the income reaches into a later financial year; the United States: tax often counts it earlier): tell the Human, who asks the accountant before the first month is drafted. An existing code: CONFLICT. The answer is the schedule as at `asOf`, today (one that starts later: that day); monthsEnded and scheduledToDate are up to then. `posted` is what is booked: months that have ended and are not posted yet are drafted by create_draft_allocations when the owner asks.',
  input: createInput,
  async run(ctx, input: InferShape<typeof createInput.shape>, call) {
    const { fyo } = ctx;
    if (
      call.reference?.schemaName === SCHEDULE &&
      (await loadRaw(fyo, SCHEDULE, call.reference.name))
    ) {
      return {
        result: await scheduleOut(fyo, call.reference.name),
        reference: call.reference,
      };
    }
    const code = input.code.trim();
    if (await fyo.db.exists(SCHEDULE, code)) {
      throw new AgentToolError(
        'CONFLICT',
        `Allocation schedule "${code}" exists`,
        { field: 'code' }
      );
    }
    const opening = input.openingDate ?? null;
    if (!opening && !(input.sourceType && input.sourceName)) {
      throw fieldError(
        'sourceName',
        'sourceType and sourceName are required (unless openingDate brings a balance in part-way)'
      );
    }
    if (Boolean(input.sourceType) !== Boolean(input.sourceName)) {
      throw fieldError('sourceName', 'give sourceType and sourceName together');
    }
    const sourceName = input.sourceName ?? '';
    const source =
      input.sourceType && input.sourceName
        ? await loadRaw(fyo, input.sourceType, input.sourceName)
        : null;
    if (input.sourceType && !source) {
      throw fieldError(
        'sourceName',
        `${input.sourceType ?? ''} "${sourceName}" does not exist`,
        'NOT_FOUND'
      );
    }
    if (source && (!source.submitted || source.cancelled)) {
      throw fieldError(
        'sourceName',
        `${sourceName} is not posted; a schedule spreads a posted amount`
      );
    }
    if (opening) {
      if (!isMonthEnd(opening)) {
        throw fieldError(
          'openingDate',
          "must be a month's last day (the allocations booked to it are in the ledger)"
        );
      }
      if (!input.total) {
        throw fieldError(
          'total',
          'is required with openingDate: the remaining amount as at it'
        );
      }
    }
    const prepaid = input.kind === 'Prepaid Expense';
    const all = await accountRows(fyo);
    const balance = await resolveAccount(fyo, input.balanceAccount, all);
    const target = await resolveAccount(fyo, input.targetAccount, all);
    for (const [field, acc, root] of [
      ['balanceAccount', balance, prepaid ? 'Asset' : 'Liability'],
      ['targetAccount', target, prepaid ? 'Expense' : 'Income'],
    ] as const) {
      if (acc.isGroup)
        throw fieldError(
          field,
          `"${acc.name}" is a group; give a leaf account`
        );
      if (acc.rootType !== root)
        throw fieldError(
          field,
          `"${acc.name}" is ${acc.rootType}; a ${input.kind} needs ${root}`
        );
    }
    let total = input.total ? fyo.pesa(input.total) : null;
    if (source) {
      const posted =
        (
          await postedOn(fyo, {
            type: input.sourceType!,
            names: [input.sourceName!],
            account: balance.name,
            prepaid,
          })
        ).get(input.sourceName!) ?? fyo.pesa(0);
      if (!posted.isPositive()) {
        throw fieldError(
          'balanceAccount',
          `${sourceName} posted nothing ${
            prepaid ? 'to (debit)' : 'to (credit)'
          } ${balance.name}`
        );
      }
      // What its returns (#283) and other schedules on it (#319) leave.
      // Read and saved in one place of the company's queue (invoke.ts), so two
      // calls at once can't both take the same rest.
      const room = opening
        ? null
        : await leftForSchedule(
            fyo,
            {
              type: input.sourceType!,
              name: input.sourceName!,
              account: balance.name,
              prepaid,
            },
            posted
          );
      const taken = room && {
        others: room.others.join(', '),
        after: [
          ...(room.returned ? ['its returns'] : []),
          ...(room.others.length ? [room.others.join(', ')] : []),
        ].join(' and '),
        left: moneyToString(room.left),
      };
      if (room && !room.left.isPositive())
        throw fieldError(
          'sourceName',
          `${sourceName} has nothing left to spread after ${taken!.after}`
        );
      if (room?.returned && room.others.length && (!total || !input.startMonth))
        throw fieldError(
          total ? 'startMonth' : 'total',
          `is required, as total and startMonth both are: ${sourceName} was returned in part and ${
            taken!.others
          } already spreads some of it. At most ${
            taken!.left
          } is left; ask the owner how much this schedule has to spread. startMonth is the first month the stopped schedule hasn't posted, and months the months left of its own`
        );
      if (room?.others.length && !total)
        throw fieldError(
          'total',
          `is required: ${
            taken!.others
          } already spreads some of ${sourceName}. At most ${
            taken!.left
          } is left; ask the owner how much this schedule has to spread`
        );
      if (room && taken!.after && total?.gt(room.left))
        throw fieldError(
          'total',
          `is more than is left of ${sourceName} after ${taken!.after} (${
            taken!.left
          })`
        );
      total = total ?? room?.left ?? posted;
      if (total.gt(posted)) {
        throw fieldError(
          'total',
          `is more than ${sourceName} posted to ${
            balance.name
          } (${moneyToString(posted)})`
        );
      }
    }
    const sourceDate = source && toCalendarDate(source.date as string);
    const afterOpening = opening ? nextMonth(opening.slice(0, 7)) : null;
    const startMonth =
      input.startMonth ??
      afterOpening ??
      (sourceDate ?? '').slice(0, 7);
    if (afterOpening && startMonth < afterOpening) {
      throw fieldError(
        'startMonth',
        `is in or before the opening's month; the remaining months start from ${afterOpening}`
      );
    }
    if (!input.earlierYear)
      await assertEarlierYear(fyo, {
        prepaid,
        spread: { startMonth, months: input.months, total: total! },
        source:
          sourceDate && !opening
            ? { name: sourceName, date: sourceDate }
            : null,
      });
    let allowance: OpeningAllowance | null = null;
    if (opening) {
      try {
        allowance = await assertOpeningInLedger(fyo, {
          code,
          kind: input.kind,
          openingDate: opening,
          total: total!,
          balanceAccount: balance.name,
        });
      } catch (e) {
        toolError(e);
      }
    }
    await fyo.doc
      .getNewDoc(SCHEDULE, {
        name: code,
        kind: input.kind,
        ...(source
          ? { sourceType: input.sourceType, sourceName: input.sourceName }
          : {}),
        ...(opening ? { openingDate: opening } : {}),
        total,
        startMonth,
        months: input.months,
        balanceAccount: balance.name,
        targetAccount: target.name,
      })
      .sync();
    await call.attach(SCHEDULE, code);
    return {
      result: {
        ...(await scheduleOut(fyo, code)),
        ...(await taxNotes(fyo, {
          kind: input.kind,
          sourceType: input.sourceType ?? '',
          sourceName: input.sourceName ?? '',
          sourceDate: sourceDate ?? '',
          openingDate: opening,
          balanceAccount: balance.name,
          last: monthEndOf(monthAfter(startMonth, input.months - 1)),
        })),
        ...(allowance
          ? {
              openingAllowance: {
                ...allowance,
                amount: moneyToString(allowance.amount),
              },
            }
          : {}),
      },
      reference: { schemaName: SCHEDULE, name: code },
    };
  },
};

/** `n` months after a month, YYYY-MM. */
function monthAfter(month: string, n: number): string {
  let at = month;
  for (let i = 0; i < n; i++) at = nextMonth(at);
  return at;
}

/** Issue 319: what a new schedule of income says about tax; absent if none. */
async function taxNotes(
  fyo: Fyo,
  x: Parameters<typeof deferredTaxNote>[1] & { last: string }
) {
  if (x.kind !== 'Deferred Revenue') return {};
  const notes = (await deferredTaxNote(fyo, x, x.last, null)) ?? [];
  const from = x.openingDate || x.sourceDate || x.last;
  // Only where the tax goes by profit: else the sentence above says it.
  if (isVietnamCompany(fyo) && !notes.length) {
    const year = await fiscalYearOf(fyo, from);
    if (x.last > year.end) notes.push(severalYearsWords);
  }
  if (fyo.singles.AccountingSettings?.country === 'United States')
    notes.push(usAheadWords);
  return notes.length ? { incomeTaxNotes: notes } : {};
}

const listInput = s.object({ asOf: s.date('As at, YYYY-MM-DD.') });

/** Task al1 (#282): schedules whose source is cancelled; absent if none. */
function cancelledOut(list: CancelledSource[]) {
  return list.length
    ? {
        sourceCancelled: list.map((x) => ({
          ...x,
          posted: moneyToString(x.posted),
        })),
      }
    : {};
}

/** Task al1 (#283): schedules whose source was returned; absent if none. */
function returnedOut(list: ReturnedSource[]) {
  return list.length
    ? {
        returned: list.map(({ toCorrect: _toCorrect, ...x }) => ({
          ...x,
          returns: x.returns.map((r) => ({
            schemaName: x.source.schemaName,
            name: r.name,
            date: r.date,
            amount: moneyToString(r.amount),
          })),
          givenBack: moneyToString(x.givenBack),
          left: moneyToString(x.left),
          posted: moneyToString(x.posted),
        })),
      }
    : {};
}

/** Issue 319: what the states say beside #255's; absent if none. */
export function sourcesOut(
  fyo: Fyo,
  r: {
  billsWithoutSchedule: BillWithoutSchedule[];
  invoicesWithoutSchedule: BillWithoutSchedule[];
  unpaidDeferred: UnpaidDeferred[];
  aboveSource: (SourceSpread & { words: Words })[];
}) {
  return {
    ...(r.billsWithoutSchedule.length
      ? {
          billsWithoutSchedule: r.billsWithoutSchedule.map((b) => ({
            ...b,
            amount: moneyToString(b.amount),
          })),
        }
      : {}),
    ...(r.invoicesWithoutSchedule.length
      ? {
          invoicesWithoutSchedule: r.invoicesWithoutSchedule.map((b) => ({
            ...b,
            amount: moneyToString(b.amount),
          })),
        }
      : {}),
    ...(r.unpaidDeferred.length
      ? {
          unpaidDeferred: r.unpaidDeferred.map((x) => ({
            ...x,
            amount: moneyToString(x.amount),
            words: unpaidWords(
              (l) => amountIn(fyo, x.amount, l),
              x.account,
              x.invoice
            ),
          })),
        }
      : {}),
    ...(r.aboveSource.length
      ? {
          aboveSource: r.aboveSource.map((x) => ({
            source: x.source,
            account: x.account,
            schedules: x.schedules,
            has: moneyToString(x.has),
            spread: moneyToString(x.spread),
            above: moneyToString(x.above!),
            words: x.words,
          })),
        }
      : {}),
  };
}
type Words = BillWithoutSchedule['words'];

/** Task al1 (#255): balances in advance with no schedule; absent if none. */
export function withoutScheduleOut(list: AccountWithoutSchedule[]) {
  return list.map((x) => ({ ...x, balance: moneyToString(x.balance) }));
}

const TIES_NOTE =
  "The schedules agree with the ledger. `ties` is false only because the accounts in accountsWithoutSchedule have a balance that no schedule covers. That isn't an error: tell the owner once, not every month.";
const TIES_NOTE_WRONG_SIDE =
  "The schedules agree with the ledger. `ties` is false only because of the accounts in accountsWithoutSchedule. One with WRONG_SIDE needs its entries checked: tell the owner until it is put right. The others aren't errors: tell the owner once, not every month.";

export async function allocationsView(fyo: Fyo, asOf: string) {
  const r = await allocationStates(fyo, asOf);
  return {
    asOf,
    schedules: r.schedules.map(stateOut),
    ledger: r.ledger.map((l) => ({
      account: l.account,
      ledger: moneyToString(l.balance),
      remaining: moneyToString(l.remaining),
    })),
    ties: r.ties,
    ...(r.withoutSchedule.length
      ? {
          accountsWithoutSchedule: withoutScheduleOut(r.withoutSchedule),
          ...(r.ledger.every((l) => l.balance.eq(l.remaining))
            ? {
                tiesNote: r.withoutSchedule.some(
                  (x) => x.reason === 'WRONG_SIDE'
                )
                  ? TIES_NOTE_WRONG_SIDE
                  : TIES_NOTE,
              }
            : {}),
        }
      : {}),
    ...sourcesOut(fyo, r),
    ...cancelledOut(r.sourceCancelled),
    ...returnedOut(r.returned),
  };
}

export const getAllocationSchedulesTool: ReadTool = {
  name: 'get_allocation_schedules',
  kind: 'read',
  description:
    "Every prepaid expense and deferred revenue schedule as at a date (#38): its source, total, first month, months, monthly amount, the months ended, scheduledToDate, what is posted, and the remaining balance (total − posted allocations); `ledger`: each balance account's ledger balance next to the schedules' remaining on it, and `ties` when all agree. A schedule whose source document is cancelled is left out of both and named in `sourceCancelled`, with what is still booked for it and words for the owner (#282). It stays listed at every date, as a schedule can't be removed: tell the owner once, and again only while postedEntries or draftEntries isn't empty. Its posted is as at the date; postedEntries, draftEntries and the words cover every date, and postedEntries is empty once nothing is left to correct: what was posted for it is taken back, also by an entry that names no schedule, and its account agrees with the other schedules. A schedule whose source was returned in all or part, by a return dated up to the date, is named in `returned` with its state, what is left and words for the owner (#283); its remaining is of what is left. If a schedule on the same account has stopped, have its new schedule set up first: until then the other schedules' account figures include its balance. A refund booked as a journal entry isn't linked to the source, so it isn't seen. `accountsWithoutSchedule` (#255): accounts for costs or income in advance that have a balance no schedule covers, with the kind, the balance (below 0 on the wrong side), the reason and words for the owner in en, vi and pl. NO_SCHEDULE: ask the owner once whether it should be spread, and never set up a schedule unasked; if they want it spread, ask whether part of it has been spread already. If not: create_allocation_schedule with the bill or entry that put it there as the source, one schedule for each, so that its own months are drafted too; if some of those months are closed, ask the accountant first. If part was spread by hand: with `openingDate` the last month end, `total` the balance then and `months` the months left, not the original bill, which would draft those months again. STARTS_LATER: a schedule brought in later starts from it, nothing to do. LATER_OTHER_AMOUNT: `schedules` start later on the account with another amount, as in a month closed late: never set up another one for it. WRONG_SIDE: its entries need checking. `ties` is false while there is one; `tiesNote` says when that is the only reason, and whether anything needs checking. An account with an unusual name isn't found until a schedule uses it. `billsWithoutSchedule` (#319): posted bills on an account for costs paid in advance that no schedule spreads, while the account holds more than its schedules explain, the latest first, with words for the owner. Ask once, as above: never set up a schedule for the whole bill when part was spread by hand, but with `openingDate` for what is left. `invoicesWithoutSchedule` (#319): the same for posted sales invoices on an account for income in advance. `unpaidDeferred` (#319, Vietnam): what customers haven't paid by the date of the income that their invoices still have on such an account (invoice, party, account, amount), where only money received belongs: tell the Human the words, who asks the accountant. Never record a payment, move the line or make an entry only to make it go away. `aboveSource` (#319): schedules made with an older version that together spread more than their source has on the account (has, spread, above): they still draft, and each month's approval says it; tell the owner to ask the accountant.",
  input: listInput,
  async run(ctx, args: InferShape<typeof listInput.shape>) {
    return allocationsView(ctx.fyo, args.asOf);
  },
};

const draftInput = s.object({
  ...writeFields,
  month: monthSpec('The month, YYYY-MM; the entry is dated its last day.'),
});

export const createDraftAllocationsTool: WriteTool = {
  name: 'create_draft_allocations',
  kind: 'write',
  description:
    "Draft the month's allocations of every schedule (#38): one journal entry dated the month's last day, two lines per schedule naming it (prepaid: expense debited, prepaid account credited; deferred: deferred account debited, income credited). Each schedule's amount is what it allocates by the month's end less what is booked for it to that date, posted or in a draft, so running it twice drafts nothing (journalEntry null). Months can be drafted again in any order (#251): when entries for the schedule are dated later, only what they leave room for is drafted; a line drafted in part says so (dueToDate, laterDrafts, laterPosted, words). A schedule left out because later entries already hold the month is in coveredLater, with words to tell the owner; aboveSchedule there is 0.00 when they hold it exactly, otherwise how far they pass the schedule. A schedule with more booked or drafted than its total gets nothing and is in aboveTotal (total, booked, above, and its entries, the latest first), with words for the owner on how to correct it. A schedule whose source document is cancelled gets nothing and is in sourceCancelled with words for the owner; a draft that already holds a month of it (draftEntries) can't be posted: discard it and draft the month again (#282). If discard_draft answers DRAFT_IN_APPROVAL: for a pending request, ask the approver to reject it first; under an approved one, call submit_document once, which is refused, and then the discard goes through (an approved batch ends with it: ask again for its other drafts). A schedule whose source was returned in all or part is in returned (#283), with words for the owner. Its state: reduced (it spreads what is left, from the return's month on), nothing-left, too-much-booked, or stopped: only the owner knows how much of the return is its own, so ask them how much is left for it and over which months, then set up a new schedule on the same source with that total, startMonth the first month the stopped one hasn't posted, and months the months left of its own (get_allocation_schedules gives its first month and months). A draft that would book past what is left can't be posted: discard it and draft the month again; one listed in draftEntries was drafted before the return and should be too. Tell the owner once, and again only when its state, draftEntries or words change: it is named in every month it covers. A month whose last day is closed gets no draft (#319): `closed` says so, with the month that takes what is still due (`takenBy`). `beforeSource`: schedules that get nothing as their source is dated in a later month, which takes it (`takenBy`). A line's `earlierYear`: that part of its amount belongs to an earlier financial year; tell the Human its words before you ask for the approval. `draftsInClosedMonths`: drafts standing in closed months, which can't be posted and hold back their amount from this month: do what the words say, discard them (and this month's draft if there is one), then draft this month again. Posts nothing: approve it, then submit_document.",
  input: draftInput,
  async run(ctx, args: InferShape<typeof draftInput.shape>, call) {
    const { fyo } = ctx;
    if (
      call.reference?.schemaName === JOURNAL_ENTRY &&
      (await loadRaw(fyo, JOURNAL_ENTRY, call.reference.name))
    ) {
      const doc = await loadDoc(
        fyo,
        JOURNAL_ENTRY,
        call.reference.name,
        'idempotencyKey'
      );
      return {
        result: {
          month: args.month,
          journalEntry: await serializeJournalEntry(fyo, doc),
          drafts: doc.submitted
            ? []
            : [{ schemaName: JOURNAL_ENTRY, name: doc.name as string }],
        },
        reference: call.reference,
      };
    }
    let out;
    try {
      out = await draftMonthlyAllocations(fyo, args.month);
    } catch (e) {
      toolError(e);
    }
    const lines = out.lines.map((l) => ({
      schedule: l.schedule,
      kind: l.kind,
      amount: moneyToString(l.amount),
      scheduledToDate: moneyToString(l.allocatedToDate),
      bookedBefore: moneyToString(l.bookedBefore),
      // Task al1 (#251): entries dated later hold the rest of what is due.
      ...(l.partly
        ? {
            dueToDate: moneyToString(l.partly.due),
            ...laterFacts(l.partly.later),
            words: l.partly.words,
          }
        : {}),
      ...(l.earlierYear
        ? {
            earlierYear: {
              amount: moneyToString(l.earlierYear.amount),
              yearEnd: l.earlierYear.year.end,
              words: l.earlierYear.words,
            },
          }
        : {}),
    }));
    // Task al1: a schedule left out for later entries, or already above its
    // total, is named.
    const leftOut = {
      ...(out.coveredLater.length
        ? {
            coveredLater: out.coveredLater.map((x) => ({
              schedule: x.schedule,
              kind: x.kind,
              dueToDate: moneyToString(x.due),
              aboveSchedule: moneyToString(x.over),
              ...laterFacts(x.later),
              words: x.words,
            })),
          }
        : {}),
      ...(out.aboveTotal.length
        ? {
            aboveTotal: out.aboveTotal.map((x) => ({
              schedule: x.schedule,
              kind: x.kind,
              total: moneyToString(x.total),
              booked: moneyToString(x.booked),
              above: moneyToString(x.above),
              entries: x.entries.map((e) => ({
                schemaName: JOURNAL_ENTRY,
                name: e.entry,
                date: e.date,
                amount: moneyToString(e.amount),
                draft: !e.submitted,
              })),
              words: x.words,
            })),
          }
        : {}),
      ...cancelledOut(out.sourceCancelled),
      ...returnedOut(out.returned),
      ...(out.closed ? { closed: out.closed } : {}),
      ...(out.beforeSource.length ? { beforeSource: out.beforeSource } : {}),
      ...(out.closedDrafts.length
        ? {
            draftsInClosedMonths: out.closedDrafts.map(({ entry, ...x }) => ({
              schemaName: JOURNAL_ENTRY,
              name: entry,
              ...x,
              amount: moneyToString(x.amount),
            })),
          }
        : {}),
    };
    if (!out.journalEntry) {
      return {
        result: {
          month: args.month,
          date: out.date,
          journalEntry: null,
          lines,
          ...leftOut,
          drafts: [],
        },
        reference: null,
      };
    }
    await call.attach(JOURNAL_ENTRY, out.journalEntry);
    const doc = await loadDoc(
      fyo,
      JOURNAL_ENTRY,
      out.journalEntry,
      'idempotencyKey'
    );
    return {
      result: {
        month: args.month,
        date: out.date,
        journalEntry: await serializeJournalEntry(fyo, doc),
        lines,
        ...leftOut,
        drafts: [{ schemaName: JOURNAL_ENTRY, name: out.journalEntry }],
      },
      reference: { schemaName: JOURNAL_ENTRY, name: out.journalEntry },
    };
  },
};
