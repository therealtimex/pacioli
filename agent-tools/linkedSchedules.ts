/**
 * Issue 319: income of an invoice that a journal entry linked to it moved to
 * an account for income in advance, and a schedule made from that entry. A
 * credit note of the invoice changes neither, so the income is too low until
 * the schedule's last month. The same for a bill whose cost an entry moved to
 * an account for costs in advance, and its debit note. Said on the note's
 * approval and to the agent that drafts it; `first` is what to do before it
 * is approved, and whom to ask.
 *
 * Only what the books show. Nothing is said when
 * - the entry is linked to another invoice or bill too;
 * - it took the amount off an account that this invoice didn't post it to;
 * - what is left of the invoice there is still as much as was moved (goods or
 *   services that nobody spread came back);
 * - another linked entry took something off the account in advance, whatever
 *   else it put there: somebody has dealt with it already;
 * - an entry without a link, dated or entered since, did so: it may have been
 *   for this invoice, as older versions advised (issue 320), and nothing says
 *   for which it was.
 *
 * Read live, for display only: not in contentHash, the snapshot or the
 * signature.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { allocationSchedules, bookedFor } from 'models/allocations/allocations';
import type { ScheduleRow } from 'models/allocations/allocations';
import { inEach } from 'models/allocations/sourceSpread';
import { getPeriodLock } from 'models/closing/periodLock';
import { fiscalYearStartOn } from 'models/fiscalYear';
import { amountIn } from 'models/fixedAssets/reconciliation';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { storedCalendarDate } from 'utils/dates';
import { postingOf } from './postingPreview';
import type { ReturnedMonthsView } from './viewTypes';

type Raw = Record<string, unknown>;
type Way = 'cancel' | 'posted' | 'closed' | 'year';
const JE = ModelNameEnum.JournalEntry as string;
const INVOICES: string[] = [
  ModelNameEnum.SalesInvoice,
  ModelNameEnum.PurchaseInvoice,
];

export async function linkedSchedulesNote(
  doc: Doc
): Promise<ReturnedMonthsView[] | null> {
  const { fyo } = doc;
  const type = doc.schemaName;
  if (!INVOICES.includes(type) || !doc.returnAgainst || doc.submitted)
    return null;
  const invoice = String(doc.returnAgainst);
  const returns = await postedReturns(fyo, type, invoice);
  const linked = await linkedTo(fyo, type, [invoice, ...returns]);
  if (!linked.length) return null;
  const isSale = type === ModelNameEnum.SalesInvoice;
  const kind = isSale ? 'Deferred Revenue' : 'Prepaid Expense';
  const spread = (await allocationSchedules(fyo)).filter(
    (s) =>
      s.kind === kind && s.sourceType === JE && linked.includes(s.sourceName)
  );
  if (!spread.length) return null;
  const sources = [...new Set(spread.map((s) => s.sourceName))];
  if (await isAnotherToo(fyo, sources, type, invoice)) return null;

  // What each entry moved, from which account: on an invoice's own side.
  const side = (n: Money) => (isSale ? n : n.neg());
  const inAdvance = new Set(spread.map((s) => s.balanceAccount));
  const moved = new Map<string, Money>();
  const sourceNets = await netsOf(fyo, JE, sources);
  for (const [account, net] of sourceNets)
    if (!inAdvance.has(account)) moved.set(account, side(net));
  const others = [...linked, ...(await linkedTo(fyo, JE, sources))].filter(
    (name) => !sources.includes(name)
  );
  others.push(...(await unlinkedSince(fyo, [...inAdvance], sources)));
  if (await takesOff(fyo, others, inAdvance, isSale)) return null;
  const dates = await daysOf(fyo, sources);

  const billed = await netsOf(fyo, type, [invoice]);
  const given = await netsOf(fyo, type, returns);
  let now: Map<string, Money>;
  try {
    now = await postsOf(doc);
  } catch {
    // It can't post as it is: the approval says that by itself.
    return null;
  }
  const zero = fyo.pesa(0);
  const on = (nets: Map<string, Money>, account: string) =>
    side((nets.get(account) ?? zero).neg());
  let tooMuch = zero;
  let left = zero;
  for (const [account, amount] of moved) {
    if (!amount.isPositive() || on(billed, account).lt(amount)) return null;
    const rest = on(billed, account)
      .add(on(given, account))
      .add(on(now, account));
    if (amount.gt(rest)) tooMuch = tooMuch.add(amount.sub(rest));
    if (rest.isPositive()) left = left.add(rest.lt(amount) ? rest : amount);
  }
  if (!tooMuch.isPositive()) return null;

  const { lockDate } = await getPeriodLock(fyo);
  // Cancelling it would put all of the amount into a year before the note's.
  const day = storedCalendarDate(doc.date as Date | string);
  if (!day) return null;
  const yearStart = await fiscalYearStartOn(fyo, day);
  const booked = new Map<string, Awaited<ReturnType<typeof bookedFor>>>();
  for (const s of spread) booked.set(s.name, await bookedFor(fyo, s));
  const wayOf = (entry: string): Way =>
    spread.some(
      (s) => s.sourceName === entry && booked.get(s.name)!.postedEntries.length
    )
      ? 'posted'
      : lockDate && dates.get(entry)!.day <= lockDate
      ? 'closed'
      : dates.get(entry)!.day < yearStart
      ? 'year'
      : 'cancel';
  const out: ReturnedMonthsView[] = [];
  for (const s of spread) {
    const toCome = s.total.sub(booked.get(s.name)!.posted);
    if (!toCome.isPositive()) continue;
    out.push({
      schedule: s.name,
      source: { schemaName: type, name: invoice },
      entry: s.sourceName,
      ...linkedScheduleWords(fyo, {
        isSale,
        invoice,
        schedule: s,
        toCome,
        off: toCome.lt(tooMuch) ? toCome : tooMuch,
        isPart: left.isPositive(),
        way: wayOf(s.sourceName),
      }),
    });
  }
  return out.length ? out : null;
}

/** Posted returns of the invoice. */
async function postedReturns(fyo: Fyo, type: string, invoice: string) {
  return (
    (await fyo.db.getAllRaw(type, {
      fields: ['name'],
      filters: { returnAgainst: invoice, submitted: true, cancelled: false },
    })) as Raw[]
  ).map((r) => String(r.name));
}

/** Posted entries linked to one of these, not cancelled. */
async function linkedTo(fyo: Fyo, type: string, names: string[]) {
  const parents = (
    (await fyo.db.getAllRaw('JournalEntryLink', {
      fields: ['parent'],
      filters: { linkedType: type, linkedName: ['in', names] },
    })) as Raw[]
  ).map((r) => String(r.parent));
  if (!parents.length) return [];
  return (
    (await fyo.db.getAllRaw(JE, {
      fields: ['name'],
      filters: {
        name: ['in', [...new Set(parents)]],
        submitted: true,
        cancelled: false,
      },
    })) as Raw[]
  ).map((r) => String(r.name));
}

/** When these are dated and were entered; no cancelled or unposted ones. */
async function daysOf(fyo: Fyo, entries: string[]) {
  return new Map(
    (
      (await fyo.db.getAllRaw(JE, {
        fields: ['name', 'date', 'created'],
        filters: { name: ['in', entries], submitted: true, cancelled: false },
      })) as Raw[]
    ).map((r) => [
      String(r.name),
      {
        day: storedCalendarDate(r.date as string) ?? '',
        entered: new Date(r.created as string).getTime(),
      },
    ])
  );
}

/**
 * One of the entries takes something off one of the accounts: a line of it,
 * not what the entry comes to, as one entry can put more there for another
 * invoice. A schedule's own month doesn't count.
 */
async function takesOff(
  fyo: Fyo,
  entries: string[],
  accounts: Set<string>,
  isSale: boolean
) {
  if (!entries.length) return false;
  const lines = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: ['parent', 'account', 'debit', 'credit', 'allocationSchedule'],
    filters: { parent: ['in', entries] },
  })) as Raw[];
  const months = new Set(
    lines.filter((l) => l.allocationSchedule).map((l) => l.parent)
  );
  return lines.some(
    (l) =>
      accounts.has(String(l.account)) &&
      !months.has(l.parent) &&
      fyo.pesa(String((isSale ? l.debit : l.credit) ?? 0)).isPositive()
  );
}

/** Posted entries on these accounts that name nothing, since the first source. */
async function unlinkedSince(fyo: Fyo, accounts: string[], sources: string[]) {
  const names = [
    ...new Set(
      (
        (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
          fields: ['referenceName'],
          filters: {
            account: ['in', accounts],
            referenceType: JE,
            reverted: false,
          },
        })) as Raw[]
      ).map((r) => String(r.referenceName))
    ),
  ];
  const when = await daysOf(fyo, names);
  const from = sources.map((name) => when.get(name)!);
  const day = from.map((s) => s.day).sort()[0];
  const entered = Math.min(...from.map((s) => s.entered));
  const linked = new Set(
    (
      (await fyo.db.getAllRaw('JournalEntryLink', {
        fields: ['parent'],
        filters: { parent: ['in', names] },
      })) as Raw[]
    ).map((r) => String(r.parent))
  );
  return [...when]
    .filter(
      ([name, w]) => !linked.has(name) && (w.day >= day || w.entered >= entered)
    )
    .map(([name]) => name);
}

/** One of the entries names another invoice or bill as well. */
async function isAnotherToo(
  fyo: Fyo,
  entries: string[],
  type: string,
  invoice: string
) {
  return (
    (await fyo.db.getAllRaw('JournalEntryLink', {
      fields: ['linkedType', 'linkedName'],
      filters: { parent: ['in', entries] },
    })) as Raw[]
  ).some(
    (l) =>
      INVOICES.includes(String(l.linkedType)) &&
      !(l.linkedType === type && l.linkedName === invoice)
  );
}

/** Debit less credit of these documents together, by account. */
async function netsOf(fyo: Fyo, type: string, names: string[]) {
  if (!names.length) return new Map<string, Money>();
  return netByAccount(
    fyo,
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['account', 'debit', 'credit'],
      filters: {
        referenceType: type,
        referenceName: ['in', names],
        reverted: false,
      },
    })) as Raw[]
  );
}

const postsOf = async (doc: Doc) =>
  netByAccount(doc.fyo, (await postingOf(doc)) as unknown as Raw[]);

function netByAccount(fyo: Fyo, rows: Raw[]) {
  const out = new Map<string, Money>();
  for (const r of rows) {
    const account = String(r.account);
    out.set(
      account,
      (out.get(account) ?? fyo.pesa(0))
        .add(String(r.debit ?? 0))
        .sub(String(r.credit ?? 0))
    );
  }
  return out;
}

function linkedScheduleWords(
  fyo: Fyo,
  x: {
    isSale: boolean;
    invoice: string;
    schedule: ScheduleRow;
    toCome: Money;
    off: Money;
    isPart: boolean;
    way: Way;
  }
) {
  const { invoice, isSale, isPart, way } = x;
  const { name, sourceName: entry, balanceAccount: account } = x.schedule;
  const words = {
    en: (toCome: string, off: string) => {
      const what = isSale ? 'income' : 'cost';
      const note = isSale ? 'credit note' : 'debit note';
      return {
        words: [
          `Journal entry ${entry} moved ${what} of ${invoice} to ${account}, and schedule ${name} still brings ${toCome} of it back in later months.`,
          `This ${note} doesn't change that: your ${what} is then too low by up to ${off} until the last of these months.`,
        ].join(' '),
        first: {
          cancel: `No month of it is posted yet, so before you approve this, have your agent cancel ${entry}: that stops the schedule.${
            isPart
              ? ` Once this ${note} is posted, have what is left of ${invoice} spread again with a new entry, dated as ${entry} was, and a new schedule.`
              : ''
          }`,
          posted: `Months of it are posted already: ask your accountant before you approve this.`,
          closed: `${entry} is in a period that is closed: ask your accountant before you approve this.`,
          year: `${entry} is in an earlier fiscal year than this ${note}: ask your accountant before you approve this. Don't cancel ${entry} yourself: that would put all of this ${what} into that year.`,
        }[way],
      };
    },
    vi: (toCome: string, off: string) => {
      const what = isSale ? 'doanh thu' : 'chi phí';
      return {
        words: [
          `Bút toán ${entry} đã chuyển ${what} của ${invoice} sang tài khoản ${account}, và lịch phân bổ ${name} còn đưa ${toCome} trở lại ${what} trong các tháng sau.`,
          `Chứng từ trả lại này không thay đổi việc đó: ${what} khi đó thấp hơn thực tế tối đa ${off} cho đến tháng cuối cùng của lịch.`,
        ].join(' '),
        first: {
          cancel: `Chưa có tháng nào được ghi sổ, nên trước khi duyệt, hãy nhờ agent của bạn hủy ${entry}: lịch phân bổ sẽ dừng.${
            isPart
              ? ` Sau khi chứng từ trả lại này được ghi sổ, hãy nhờ agent của bạn phân bổ lại phần còn lại của ${invoice} bằng bút toán mới, ghi cùng ngày với ${entry}, và lịch phân bổ mới.`
              : ''
          }`,
          posted: `Đã có tháng được ghi sổ: hãy hỏi kế toán trước khi duyệt.`,
          closed: `${entry} thuộc kỳ đã khóa sổ: hãy hỏi kế toán trước khi duyệt.`,
          year: `${entry} thuộc năm tài chính trước năm của chứng từ trả lại này: hãy hỏi kế toán trước khi duyệt. Đừng tự hủy ${entry}: khi đó toàn bộ khoản ${what} này sẽ bị tính vào năm đó.`,
        }[way],
      };
    },
    pl: (toCome: string, off: string) => {
      const [from, low] = isSale
        ? ['przychód', 'przychód będzie za niski']
        : ['koszt', 'koszt będzie za niski'];
      return {
        words: [
          `Zapis ${entry} przeniósł ${from} z ${invoice} na konto ${account}, a harmonogram ${name} przywróci jeszcze ${toCome} w kolejnych miesiącach.`,
          `Ta korekta tego nie zmienia: do ostatniego z tych miesięcy ${low} o najwyżej ${off}.`,
        ].join(' '),
        first: {
          cancel: `Żaden miesiąc nie jest jeszcze zaksięgowany, więc zanim to zatwierdzisz, poproś agenta o anulowanie ${entry}: harmonogram się wtedy zatrzyma.${
            isPart
              ? ` Gdy korekta zostanie zaksięgowana, poproś o ponowne rozłożenie tego, co zostaje z ${invoice}, nowym zapisem z datą taką jak ${entry} i nowym harmonogramem.`
              : ''
          }`,
          posted: `Niektóre miesiące są już zaksięgowane: zapytaj księgowego, zanim to zatwierdzisz.`,
          closed: `${entry} jest w zamkniętym okresie: zapytaj księgowego, zanim to zatwierdzisz.`,
          year: `${entry} jest we wcześniejszym roku obrotowym niż ta korekta: zapytaj księgowego, zanim to zatwierdzisz. Nie anuluj samodzielnie ${entry}: cały ten ${from} trafiłby wtedy do tamtego roku.`,
        }[way],
      };
    },
  };
  const said = (l: 'en' | 'vi' | 'pl') =>
    words[l](amountIn(fyo, x.toCome, l), amountIn(fyo, x.off, l));
  return {
    words: inEach((l) => said(l).words),
    first: {
      by: way === 'cancel' ? ('agent' as const) : ('accountant' as const),
      words: inEach((l) => said(l).first),
    },
  };
}
