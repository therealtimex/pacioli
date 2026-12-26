/**
 * Issue 320: which schedule an entry made by hand has already corrected.
 *
 * Older versions went on drafting months of a returned or cancelled bill, and
 * advised taking them back with an entry that names no schedule. The account
 * then agrees. When a second bill is returned, it differs again, and only the
 * second one still needs a correction. Two signs, in this order:
 *
 * 1. **The entry's `links`** (issue 231) name the schedule's source or a
 *    return of it: it counts for that schedule.
 * 2. **The order in the ledger:** if the account agreed just before a return
 *    was entered, what was booked too much by then is settled.
 *
 * The order is that of the account's rows, by `created`, a tie by their
 * number; the first row of a document counts, as a repair writes new ones.
 * An entry from before that return that was cancelled after it settles
 * nothing any more. Where the two orders contradict each other (a clock set back), a return was
 * cancelled since, or an entry was imported since (it has the time of the
 * import, not its own), there is no order, and Pacioli says it can't tell.
 *
 * Reads only.
 */
import type { Fyo } from 'fyo';
import { amountIn } from 'models/fixedAssets/reconciliation';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import type { ScheduleRow } from './allocations';
import type { PageWords } from './returnedWords';
import { ReturnEffect, leftAt, returnEffects } from './sourceReturns';
import { inEach } from './sourceSpread';

type Raw = Record<string, unknown>;
const INVOICES: string[] = [
  ModelNameEnum.PurchaseInvoice,
  ModelNameEnum.SalesInvoice,
];

interface Row {
  no: number;
  at: number;
  type: string;
  name: string;
  /** On the account's own side: what it adds to what is left to spread. */
  amount: Money;
  reverts: boolean;
}

/** One entry of a month for one schedule. */
interface Month {
  schedule: string;
  entry: string;
  amount: Money;
  cancelled: boolean;
}

export interface TooMuch {
  schedule: string;
  /** What is booked for it beyond what is left of its source. */
  amount: Money;
  /** What of that still has to be taken back. */
  open: Money;
  /** Every schedule that its months' entries hold. */
  within: string[];
}

export interface TakenBack {
  /** Every schedule with too much booked, by name. */
  all: TooMuch[];
  /** `open` is known for each of them. */
  told: boolean;
  /** The account less what the schedules expect; bills in none left out. */
  differs: Money;
  /** Those that an entry had settled which was cancelled since. */
  reopened: string[];
}

/** A return or a cancelled source changes what this one spreads. */
const touched = (s: ScheduleRow) =>
  s.sourceCancelled ||
  Boolean(
    s.returns &&
      !s.returns.stopped &&
      (s.returns.given.length || s.returns.start.lt(s.total))
  );

/**
 * What entries by hand have settled on an account, over all dates. Null when
 * only one schedule was ever touched and every bill on it has a schedule: the
 * account alone says it then.
 */
export async function takenBackByHand(
  fyo: Fyo,
  account: string,
  /** Every schedule of the account, of one kind. */
  schedules: ScheduleRow[],
  /** The account less what its schedules expect (accountDiffers). */
  accountDiffers: Money
): Promise<TakenBack | null> {
  const zero = fyo.pesa(0);
  const add = (ms: Money[]) => ms.reduce((a, m) => a.add(m), zero);
  const changed = schedules.filter(touched);
  if (!changed.length) return null;
  const prepaid = schedules[0].kind === 'Prepaid Expense';
  const rows = await accountRows(fyo, account, prepaid);
  const invoices = await invoicesOf(fyo, rows);
  const outside = (end: Row | null) =>
    outsideSchedules(fyo, rows, invoices, schedules, end);
  const outsideNow = outside(null);
  if (
    changed.length < 2 &&
    outsideNow.isZero() &&
    !(await linkedAmounts(fyo, rows, changed, invoices)).size
  )
    return null;

  const months = await monthsOf(fyo, schedules);
  const imported = await importedEntries(fyo, rows);
  const rowsOf = (type: string, name: string) =>
    rows.filter((r) => r.type === type && r.name === name);
  const postedBy = (s: ScheduleRow, end: Row | null) =>
    add(
      months
        .filter((m) => {
          if (m.schedule !== s.name) return false;
          if (!end) return !m.cancelled;
          const own = rowsOf(ModelNameEnum.JournalEntry, m.entry);
          if (!own.length || !isBefore(own[0], end)) return false;
          return !m.cancelled || !isBefore(own[own.length - 1], end);
        })
        .map((m) => m.amount)
    );
  const tooMuch = (s: ScheduleRow, left: Money, end: Row | null) => {
    const above = postedBy(s, end).sub(left);
    return above.isPositive() ? above : zero;
  };
  const cancelRow = (s: ScheduleRow) =>
    rowsOf(s.sourceType, s.sourceName)
      .filter((r) => r.reverts)
      .pop();

  const all: TooMuch[] = changed
    .map((s) => {
      const left = s.sourceCancelled ? zero : leftAt(fyo, s.returns!);
      const amount = tooMuch(s, left, null);
      const live = months.filter((m) => !m.cancelled);
      const own = new Set(
        live.filter((m) => m.schedule === s.name).map((m) => m.entry)
      );
      const within = [
        ...new Set(live.filter((m) => own.has(m.entry)).map((m) => m.schedule)),
      ];
      return { schedule: s.name, amount, open: amount, within };
    })
    .filter((x) => x.amount.isPositive())
    .sort((a, b) => a.schedule.localeCompare(b.schedule));

  /** What was too much just before `end`, if the account agreed then. */
  const settledBefore = async (
    end: Row
  ): Promise<Map<string, Money> | null> => {
    if (!inOrder(rows, end)) return null;
    if (rows.some((r) => imported.has(r.no) && !isBefore(r, end))) return null;
    // A return cancelled since: what it took off then isn't stored.
    if (
      invoices.some(
        (i) =>
          i.returnAgainst &&
          i.cancelled &&
          rowsOf(i.type, i.name).some((r) => !isBefore(r, end)) &&
          rowsOf(i.type, i.name).some((r) => isBefore(r, end))
      )
    )
      return null;
    // One whose time is wrong is left out here: the account doesn't agree then.
    const then = schedules.filter((s) => s.created < end.at);
    if (then.some((s) => s.sourceCancelled && !cancelRow(s))) return null;
    const effects = await returnEffects(fyo, then, end.at);
    const out = new Map<string, Money>();
    let expected = zero;
    for (const s of then) {
      const gone = s.sourceCancelled && isBefore(cancelRow(s)!, end);
      const e: ReturnEffect | undefined = effects.get(s.name);
      if (!gone && e?.stopped) continue;
      const left = gone ? zero : e ? leftAt(fyo, e) : s.total;
      const above = tooMuch(s, left, end);
      const isChanged = gone || (e && touched({ ...s, returns: e }));
      if (isChanged) out.set(s.name, above);
      if (!gone && !(isChanged && above.isPositive()))
        expected = expected.add(left.sub(postedBy(s, end)));
    }
    const held = add(rows.filter((r) => isBefore(r, end)).map((r) => r.amount));
    const differs = held.sub(expected);
    return differs.isZero() || differs.eq(outside(end)) ? out : null;
  };

  const events = [
    ...invoices
      .filter((i) => i.returnAgainst)
      .map((i) => rowsOf(i.type, i.name)[0]),
    ...changed.filter((s) => s.sourceCancelled).map(cancelRow),
  ]
    .filter((r): r is Row => Boolean(r))
    .sort((a, b) => b.no - a.no);
  let since: Row | null = null;
  let settled = new Map<string, Money>();
  for (const event of events) {
    const found = await settledBefore(event);
    if (!found) continue;
    [since, settled] = [event, found];
    break;
  }
  const of = schedules.filter((s) => all.some((x) => x.schedule === s.name));
  const linked = await linkedAmounts(
    fyo,
    rows.filter((r) => !since || !isBefore(r, since)),
    of,
    invoices
  );
  // What had settled one by then, and was cancelled after it.
  const undone = undoneSince(rows, since).filter(
    (r) => !months.some((m) => m.entry === r.name)
  );
  const undoneLinked = await linkedAmounts(fyo, undone, of, invoices);
  const undoneElse = add(undone.map((r) => r.amount)).sub(
    add([...undoneLinked.values()])
  );
  const had = all.filter((x) => settled.get(x.schedule)?.isPositive());
  const reopened: string[] = [];
  const least = (a: Money, b: Money) => (a.gt(b) ? b : a);
  for (const x of all) {
    x.open = x.open.sub(least(settled.get(x.schedule) ?? zero, x.open));
    const again = (undoneLinked.get(x.schedule) ?? zero).add(
      had.length === 1 && x === had[0] && undoneElse.isPositive()
        ? undoneElse
        : zero
    );
    if (again.isPositive()) reopened.push(x.schedule);
    x.open = least(x.open.add(again), x.amount);
    x.open = x.open.sub(least(linked.get(x.schedule) ?? zero, x.open));
  }

  // What nothing above explains: entries by hand for an unknown schedule.
  const open = add(all.map((x) => x.open));
  let differs = accountDiffers;
  const beyond = differs.add(open);
  if (!beyond.isZero() && !beyond.lt(outsideNow))
    differs = differs.sub(outsideNow);
  let rest = differs.add(open);
  // Nothing was corrected, and something else went off the account.
  if (rest.isNegative() && all.every((x) => x.open.eq(x.amount))) rest = zero;
  // Of several that were settled, which one the cancelled entry was for.
  const unknown = had.length > 1 && !undoneElse.isZero();
  if (unknown && differs.add(add(all.map((x) => x.amount))).isZero()) {
    // Every one of them was cancelled: nothing by hand is left.
    for (const x of all) x.open = x.amount;
    return { all, told: true, differs, reopened: had.map((x) => x.schedule) };
  }
  return { all, told: rest.isZero() && !unknown, differs, reopened };
}

const isBefore = (r: Row, end: Row) =>
  r.at < end.at || (r.at === end.at && r.no < end.no);

/** The rows of entries from before `since` that were cancelled after it. */
const undoneSince = (rows: Row[], since: Row | null) =>
  rows.filter(
    (r) =>
      since &&
      r.type === ModelNameEnum.JournalEntry &&
      !r.reverts &&
      isBefore(r, since) &&
      rows.some(
        (x) =>
          x.reverts &&
          x.type === r.type &&
          x.name === r.name &&
          !isBefore(x, since)
      )
  );

/** The rows' times and their numbers say the same about `end`. */
const inOrder = (rows: Row[], end: Row) =>
  end.at > 0 &&
  rows.every((r) => r.at > 0 && isBefore(r, end) === r.no < end.no);

/** Every row ever written on the account, reverted or not, in order. */
async function accountRows(
  fyo: Fyo,
  account: string,
  prepaid: boolean
): Promise<Row[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: [
      'name',
      'created',
      'debit',
      'credit',
      'reverts',
      'referenceType',
      'referenceName',
    ],
    filters: { account },
  })) as Raw[];
  return rows
    .map((r) => {
      const net = fyo.pesa(String(r.debit ?? 0)).sub(String(r.credit ?? 0));
      return {
        no: Number(r.name),
        at: new Date(r.created as string).getTime() || 0,
        type: String(r.referenceType ?? ''),
        name: String(r.referenceName ?? ''),
        amount: prepaid ? net : net.neg(),
        reverts: Boolean(r.reverts),
      };
    })
    .sort((a, b) => a.no - b.no);
}

/** The numbers of the rows whose entry came in by an import. */
async function importedEntries(fyo: Fyo, rows: Row[]): Promise<Set<number>> {
  const entries = rows.filter((r) => r.type === ModelNameEnum.JournalEntry);
  if (!entries.length) return new Set();
  const records = (await fyo.db.getAllRaw('AgentImportRecord', {
    fields: ['referenceName'],
    filters: {
      referenceType: ModelNameEnum.JournalEntry,
      referenceName: ['in', [...new Set(entries.map((r) => r.name))]],
    },
  })) as Raw[];
  const names = new Set(records.map((r) => String(r.referenceName)));
  return new Set(entries.filter((r) => names.has(r.name)).map((r) => r.no));
}

interface OnAccount {
  type: string;
  name: string;
  returnAgainst: string;
  cancelled: boolean;
}

/** The invoices and returns with a row on the account. */
async function invoicesOf(fyo: Fyo, rows: Row[]): Promise<OnAccount[]> {
  const out: OnAccount[] = [];
  for (const type of INVOICES) {
    const names = [
      ...new Set(rows.filter((r) => r.type === type).map((r) => r.name)),
    ];
    if (!names.length) continue;
    const found = (await fyo.db.getAllRaw(type, {
      fields: ['name', 'returnAgainst', 'cancelled'],
      filters: { name: ['in', names] },
    })) as Raw[];
    out.push(
      ...found.map((d) => ({
        type,
        name: String(d.name),
        returnAgainst: String(d.returnAgainst || ''),
        cancelled: Boolean(d.cancelled),
      }))
    );
  }
  return out;
}

/** What bills in no schedule, less their returns, had there before `end`. */
function outsideSchedules(
  fyo: Fyo,
  rows: Row[],
  invoices: OnAccount[],
  schedules: ScheduleRow[],
  end: Row | null
): Money {
  const spread = new Set(
    schedules
      .filter((s) => !end || s.created < end.at)
      .map((s) => `${s.sourceType} ${s.sourceName}`)
  );
  const without = new Set(
    invoices
      .filter((i) => !spread.has(`${i.type} ${i.returnAgainst || i.name}`))
      .map((i) => `${i.type} ${i.name}`)
  );
  const net = rows
    .filter(
      (r) => without.has(`${r.type} ${r.name}`) && (!end || isBefore(r, end))
    )
    .reduce((a, r) => a.add(r.amount), fyo.pesa(0));
  return net.isPositive() ? net : fyo.pesa(0);
}

/** The posted entries that name a schedule, also those cancelled since. */
async function monthsOf(fyo: Fyo, schedules: ScheduleRow[]): Promise<Month[]> {
  const of = new Map(schedules.map((s) => [s.name, s]));
  const lines = (
    (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
      fields: ['parent', 'account', 'debit', 'credit', 'allocationSchedule'],
      filters: { allocationSchedule: ['in', [...of.keys()]] },
    })) as Raw[]
  ).filter(
    (l) => of.get(String(l.allocationSchedule))?.targetAccount === l.account
  );
  if (!lines.length) return [];
  const entries = new Map(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
        fields: ['name', 'submitted', 'cancelled'],
        filters: {
          name: ['in', [...new Set(lines.map((l) => String(l.parent)))]],
        },
      })) as Raw[]
    )
      .filter((e) => e.submitted)
      .map((e) => [String(e.name), e])
  );
  return lines
    .filter((l) => entries.has(String(l.parent)))
    .map((l) => {
      const schedule = String(l.allocationSchedule);
      const net = fyo.pesa(String(l.debit ?? 0)).sub(String(l.credit ?? 0));
      return {
        schedule,
        entry: String(l.parent),
        amount: of.get(schedule)!.kind === 'Prepaid Expense' ? net : net.neg(),
        cancelled: Boolean(entries.get(String(l.parent))!.cancelled),
      };
    });
}

/**
 * What entries linked to a schedule's source, or to a return of it, have
 * taken back. An entry linked to two sources, and a source with two such
 * schedules, say nothing about which one. One that takes more off the account
 * (moving a part to a fixed asset, say) takes nothing back.
 */
async function linkedAmounts(
  fyo: Fyo,
  rows: Row[],
  schedules: ScheduleRow[],
  invoices: OnAccount[]
): Promise<Map<string, Money>> {
  const out = new Map<string, Money>();
  const byHand = rows.filter((r) => r.type === ModelNameEnum.JournalEntry);
  if (!byHand.length || !schedules.length) return out;
  const names = [...new Set(byHand.map((r) => r.name))];
  const months = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
        fields: ['parent', 'allocationSchedule'],
        filters: { parent: ['in', names] },
      })) as Raw[]
    )
      .filter((l) => l.allocationSchedule)
      .map((l) => String(l.parent))
  );
  const links = (await fyo.db.getAllRaw('JournalEntryLink', {
    fields: ['parent', 'linkedType', 'linkedName'],
    filters: { parent: ['in', names] },
  })) as Raw[];
  for (const entry of names) {
    if (months.has(entry)) continue;
    const sources = new Set(
      links
        .filter((l) => l.parent === entry)
        .map((l) => {
          const [type, name] = [String(l.linkedType), String(l.linkedName)];
          const i = invoices.find((x) => x.type === type && x.name === name);
          return `${type} ${i?.returnAgainst || name}`;
        })
    );
    const of = schedules.filter((s) =>
      sources.has(`${s.sourceType} ${s.sourceName}`)
    );
    if (of.length !== 1) continue;
    const amount = byHand
      .filter((r) => r.name === entry)
      .reduce((a, r) => a.add(r.amount), fyo.pesa(0));
    if (!amount.isPositive()) continue;
    const s = of[0].name;
    out.set(s, (out.get(s) ?? fyo.pesa(0)).add(amount));
  }
  return out;
}

/**
 * What to tell the owner to do for one schedule with too much booked; null
 * when the account alone says it, and the words from before issue 320 hold:
 * the caller then uses `differs` of `forOne`.
 */
export function takenBackWords(
  fyo: Fyo,
  back: TakenBack,
  s: Pick<ScheduleRow, 'name' | 'kind' | 'balanceAccount' | 'targetAccount'>,
  /** What an entry by hand would be linked to: a return, or the source. */
  document: string
): PageWords | null {
  const mine = back.all.find((x) => x.schedule === s.name);
  if (!mine || back.differs.isZero()) return null;
  const { all, told, differs } = back;
  const corrected = all
    .filter((x) => x.open.lt(x.amount))
    .map((x) => x.schedule);
  if (told && !corrected.length) return null;
  if (told && mine.open.isZero())
    return {
      en: ` That was already taken back by hand, so there is nothing to correct for ${s.name}.`,
      vi: ` Phần này đã được ghi giảm lại bằng bút toán riêng, nên ${s.name} không cần điều chỉnh gì.`,
      pl: ` Wycofano to już osobnym zapisem, więc dla ${s.name} nie trzeba nic korygować.`,
    };
  if (told) {
    const [debit, credit] =
      s.kind === 'Prepaid Expense'
        ? [s.balanceAccount, s.targetAccount]
        : [s.targetAccount, s.balanceAccount];
    // Cancelling the months would correct these a second time.
    const twice = corrected.filter((x) => mine.within.includes(x));
    const by = twice.filter((x) => x !== s.name).join(', ');
    const dont = by
      ? {
          en: ` Don't cancel the allocations: they also hold ${by}, already corrected by hand.`,
          vi: ` Đừng hủy các bút toán phân bổ: các bút toán đó còn gồm ${by}, đã được điều chỉnh bằng bút toán riêng.`,
          pl: ` Nie anuluj rozliczeń: obejmują też ${by}, już skorygowane osobnym zapisem.`,
        }
      : twice.length
      ? {
          en: " Don't cancel the allocations: part of that was already taken back by hand.",
          vi: ' Đừng hủy các bút toán phân bổ: một phần số đó đã được ghi giảm lại bằng bút toán riêng.',
          pl: ' Nie anuluj rozliczeń: część tej kwoty wycofano już osobnym zapisem.',
        }
      : { en: '', vi: '', pl: '' };
    const again = back.reopened.includes(s.name);
    const why = {
      en: again ? ' An entry that had corrected this was cancelled since.' : '',
      vi: again ? ' Một bút toán đã điều chỉnh phần này sau đó đã bị hủy.' : '',
      pl: again ? ' Zapis, który to skorygował, później anulowano.' : '',
    };
    return inEach((l) => {
      const m = amountIn(fyo, mine.open, l);
      return {
        en: `${why.en} Ask your accountant to take ${m} back once, with a journal entry in an open month: debit ${debit}, credit ${credit}, linked to ${document}.${dont.en}`,
        vi: `${why.vi} Hãy nhờ kế toán ghi giảm lại ${m} một lần, bằng một bút toán trong tháng còn mở: Nợ ${debit}, Có ${credit}, liên kết với ${document}.${dont.vi}`,
        pl: `${why.pl} Poproś księgowego o jednorazowe wycofanie ${m} zapisem w otwartym miesiącu: Wn ${debit}, Ma ${credit}, z powiązaniem do ${document}.${dont.pl}`,
      }[l];
    });
  }
  if (all.length < 2 && !corrected.length) return null;
  const account = s.balanceAccount;
  if (differs.isPositive())
    return inEach((l) => {
      const m = amountIn(fyo, differs, l);
      return {
        en: ` Entries made by hand have already taken back at least that much, so there is nothing more to take back. ${account} is ${m} above what the schedules expect: ask your accountant what that is.`,
        vi: ` Các bút toán riêng đã ghi giảm lại ít nhất bằng số đó, nên không cần ghi giảm thêm. ${account} đang cao hơn ${m} so với số các lịch phân bổ còn lại: hãy hỏi kế toán đó là khoản gì.`,
        pl: ` Osobne zapisy wycofały już co najmniej tyle, więc nie trzeba wycofywać nic więcej. Saldo konta ${account} jest o ${m} wyższe, niż wynika z harmonogramów: zapytaj księgowego, co to jest.`,
      }[l];
    });
  return inEach((l) => {
    const m = amountIn(fyo, differs.abs(), l);
    const list = all
      .map((x) => `${x.schedule} (${amountIn(fyo, x.amount, l)})`)
      .join(', ');
    return {
      en: ` Too much is booked for ${list}, and some of it was taken back by hand. Pacioli can't tell for which schedule. ${account} is ${m} below what the schedules expect, so only ${m} in all is still to be taken back. Find out with your accountant which one was already corrected before anything is changed, and don't cancel the allocations.`,
      vi: ` Số đã ghi thừa là của ${list}, và một phần đã được ghi giảm lại bằng bút toán riêng. Pacioli không biết phần đó thuộc lịch nào. ${account} đang thấp hơn ${m} so với số các lịch phân bổ còn lại, nên tổng cộng chỉ còn ${m} cần ghi giảm lại. Hãy cùng kế toán xác định lịch nào đã được điều chỉnh trước khi thay đổi gì, và đừng hủy các bút toán phân bổ.`,
      pl: ` Za dużo zaksięgowano dla: ${list}, a część wycofano już osobnymi zapisami. Pacioli nie wie, dla którego harmonogramu. Saldo konta ${account} jest o ${m} niższe, niż wynika z harmonogramów, więc łącznie trzeba wycofać jeszcze tylko ${m}. Zanim cokolwiek zmienisz, ustal z księgowym, który harmonogram już skorygowano, i nie anuluj rozliczeń.`,
    }[l];
  });
}

/** The account's difference that is this schedule's own. */
export function differsForOne(
  fyo: Fyo,
  back: TakenBack,
  schedule: string
): Money {
  const mine = back.all.find((x) => x.schedule === schedule);
  if (mine) return back.told ? mine.open.neg() : back.differs;
  // Not booked too much: only what the others don't explain can be its own.
  return back.told ? fyo.pesa(0) : back.differs;
}
