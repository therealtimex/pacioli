/**
 * Issue 319: schedules and the months that are closed (the period lock).
 *
 * - **A closed month gets no draft:** it couldn't be posted. What it needs is
 *   in the first open month's draft, as each draft takes all that is due by
 *   its own month's end.
 * - **A draft that already stands in a closed month** counts as booked, so a
 *   later month misses it. It is named there, with the way on.
 * - **Months of an earlier financial year** aren't caught up without a word,
 *   whether it is closed or not: a cost that matters belongs to its own year
 *   (Circular 133 Art. 73(6)). earlierYearAmount says how much that is.
 * - **A month before the source's own** gets no draft either: the account
 *   would go below zero. The source's month takes it.
 *
 * The words are finance-architect's (26 December 2026) or made from them.
 */
import type { Fyo } from 'fyo';
import { getPeriodLock } from 'models/closing/periodLock';
import { fiscalYearOf, previousFiscalYear } from 'models/fiscalYear';
import type { FiscalYear } from 'models/fiscalYear';
import { monthIn } from 'models/fixedAssets/laterDepreciationWords';
import { amountIn, dayIn } from 'models/fixedAssets/reconciliation';
import { monthEndOf } from 'models/schedules/monthRoom';
import type { Money } from 'pesa';
import type { PageWords } from './returnedWords';

const monthAfter = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
};

/** The first month whose last day is still open. */
export function firstOpenMonth(lockDate: string): string {
  const month = lockDate.slice(0, 7);
  return monthEndOf(month) > lockDate ? month : monthAfter(month);
}

export interface ClosedMonth {
  lockDate: string;
  /** The month whose draft takes what this one still needs. */
  takenBy: string;
  words: PageWords;
}

/** The month asked for, when its last day is closed; else null. */
export async function closedMonth(
  fyo: Fyo,
  month: string
): Promise<ClosedMonth | null> {
  const { lockDate } = await getPeriodLock(fyo);
  if (!lockDate || monthEndOf(month) > lockDate) return null;
  const takenBy = firstOpenMonth(lockDate);
  const at = (l: 'en' | 'vi' | 'pl') => ({
    day: dayIn(lockDate, l),
    month: monthIn(month, l),
    next: monthIn(takenBy, l),
  });
  const [en, vi, pl] = [at('en'), at('vi'), at('pl')];
  return {
    lockDate,
    takenBy,
    words: {
      en: `The books are closed up to ${en.day}, so nothing is drafted for ${en.month}. The draft for ${en.next} takes anything still due for it.`,
      vi: `Sổ đã khóa đến ngày ${vi.day}, nên không lập phân bổ cho tháng ${vi.month}. Bản nháp của tháng ${vi.next} sẽ gồm cả phần còn thiếu của tháng này.`,
      pl: `Księgi są zamknięte do ${pl.day}, więc za ${pl.month} nic nie jest przygotowywane. Szkic za ${pl.next} obejmie to, czego jeszcze brakuje.`,
    },
  };
}

export interface ClosedDraft {
  entry: string;
  date: string;
  schedules: string[];
  /** What it holds back from a later month. */
  amount: Money;
  words: PageWords;
}

/** The drafts dated in closed months, from each schedule's open entries. */
export async function closedDrafts(
  fyo: Fyo,
  month: string,
  open: { schedule: string; entry: string; date: string; amount: Money }[]
): Promise<ClosedDraft[]> {
  const { lockDate } = await getPeriodLock(fyo);
  if (!lockDate) return [];
  const byEntry = new Map<string, Omit<ClosedDraft, 'words'>>();
  for (const x of open) {
    if (x.date > lockDate) continue;
    const at = byEntry.get(x.entry);
    byEntry.set(x.entry, {
      entry: x.entry,
      date: x.date,
      schedules: [...(at?.schedules ?? []), x.schedule],
      amount: x.amount.add(at?.amount ?? fyo.pesa(0)),
    });
  }
  return [...byEntry.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((x) => {
      const its = x.date.slice(0, 7);
      const a = (l: 'en' | 'vi' | 'pl') => amountIn(fyo, x.amount, l);
      return {
        ...x,
        words: {
          en: `The draft ${x.entry} of ${monthIn(
            its,
            'en'
          )} can't be posted, as that month is closed. Its ${a(
            'en'
          )} is missing from ${monthIn(
            month,
            'en'
          )}. Discard it, and the draft of ${monthIn(
            month,
            'en'
          )} if there is one, then draft ${monthIn(month, 'en')} again.`,
          vi: `Không thể ghi sổ bản nháp ${x.entry} của tháng ${monthIn(
            its,
            'vi'
          )} vì tháng đó đã khóa sổ. Số ${a(
            'vi'
          )} trong đó còn thiếu ở tháng ${monthIn(
            month,
            'vi'
          )}. Hãy bỏ bản nháp này, và bản nháp của tháng ${monthIn(
            month,
            'vi'
          )} nếu có, rồi lập lại phân bổ cho tháng ${monthIn(month, 'vi')}.`,
          pl: `Szkicu ${x.entry} za ${monthIn(
            its,
            'pl'
          )} nie można zaksięgować, bo ten miesiąc jest zamknięty. Brakuje przez to ${a(
            'pl'
          )} w szkicu za ${monthIn(
            month,
            'pl'
          )}. Usuń go oraz szkic za ${monthIn(
            month,
            'pl'
          )}, jeśli istnieje, i przygotuj szkic za ${monthIn(
            month,
            'pl'
          )} ponownie.`,
        },
      };
    });
}

export interface EarlierYear {
  amount: Money;
  /** The last financial year before the first open month. */
  year: { start: string; end: string };
  /** Closed to its end; an open one's months can still be drafted. */
  closed: boolean;
  /** "2025", for a sentence of the caller's own. */
  name: PageWords;
  words: PageWords;
  /** For whoever approves the draft: they can't discard it themselves. */
  toApprove: PageWords;
}

/** "2025", or the day it ended for a year that isn't a calendar year. */
function yearIn(fy: FiscalYear, andBefore: boolean): PageWords {
  const name = nameOfYear(fy);
  return andBefore
    ? {
        en: `${name.en} and before`,
        vi: `${name.vi} trở về trước`,
        pl: `${name.pl} i wcześniejszych lat`,
      }
    : name;
}

function nameOfYear(fy: FiscalYear): PageWords {
  const own = fy.start.slice(0, 4);
  if (fy.start.endsWith('-01-01') && fy.end === `${own}-12-31`)
    return { en: own, vi: own, pl: own };
  return {
    en: `the year to ${dayIn(fy.end, 'en')}`,
    vi: `tài chính kết thúc ngày ${dayIn(fy.end, 'vi')}`,
    pl: `zakończonego ${dayIn(fy.end, 'pl')}`,
  };
}

/**
 * What of an amount booked on `date` belongs to earlier financial years; null
 * for nothing. `by`: what is due by a month's end, less what is booked
 * already. `from`: the schedule's first month. `source`: what it spreads,
 * for a year that ended before it. An open year is told as well: its own
 * months can still be drafted first.
 */
export async function earlierYearAmount(
  fyo: Fyo,
  date: string,
  from: string,
  by: (monthEnd: string) => Money,
  source: { name: string; date: string } | null
): Promise<EarlierYear | null> {
  const { lockDate } = await getPeriodLock(fyo);
  const year = await previousFiscalYear(fyo, await fiscalYearOf(fyo, date));
  const amount = by(year.end);
  if (!amount.isPositive()) return null;
  const closed = Boolean(lockDate && year.end <= lockDate);
  const before = Boolean(source && source.date > year.end);
  const a = (l: 'en' | 'vi' | 'pl') => amountIn(fyo, amount, l);
  const name = yearIn(year, from < year.start.slice(0, 7));
  const last = year.end.slice(0, 7);
  const start = {
    en: `${a('en')} of this belongs to ${name.en}`,
    vi: `Trong đó ${a('vi')} thuộc năm ${name.vi}`,
    pl: `Z tego ${a('pl')} dotyczy`,
  };
  const at = (l: 'en' | 'vi' | 'pl') => monthIn(last, l);
  /** Null: the year is open, and its own months can be drafted first. */
  const ask: PageWords | null = closed
    ? {
        en: `${start.en}, which is closed. Ask your accountant before you approve.`,
        vi: `${start.vi} đã khóa sổ. Hãy hỏi kế toán trước khi phê duyệt.`,
        pl: `${start.pl} zamkniętego roku ${name.pl}. Zapytaj księgowego, zanim zatwierdzisz.`,
      }
    : before
    ? {
        en: `${start.en}, before ${
          source!.name
        }. Ask your accountant before you approve.`,
        vi: `${start.vi}, trước ngày của ${
          source!.name
        }. Hãy hỏi kế toán trước khi phê duyệt.`,
        pl: `${start.pl} roku ${name.pl}, sprzed daty ${
          source!.name
        }. Zapytaj księgowego, zanim zatwierdzisz.`,
      }
    : null;
  const open = {
    en: `${start.en}, which is still open.`,
    vi: `${start.vi} chưa khóa sổ.`,
    pl: `${start.pl} roku ${name.pl}, który nie jest jeszcze zamknięty.`,
  };
  return {
    amount,
    year: { start: year.start, end: year.end },
    closed,
    name,
    words: ask ?? {
      en: `${open.en} Discard this draft, and draft ${at('en')} first.`,
      vi: `${open.vi} Hãy bỏ bản nháp này và lập phân bổ cho tháng ${at(
        'vi'
      )} trước.`,
      pl: `${open.pl} Usuń ten szkic i najpierw przygotuj szkic za ${at(
        'pl'
      )}.`,
    },
    toApprove: ask ?? {
      en: `${
        open.en
      } Reject this request, and ask your agent to discard the draft and draft ${at(
        'en'
      )} first.`,
      vi: `${
        open.vi
      } Hãy từ chối yêu cầu này, rồi nhờ agent của bạn bỏ bản nháp và lập phân bổ cho tháng ${at(
        'vi'
      )} trước.`,
      pl: `${
        open.pl
      } Odrzuć tę prośbę i poproś agenta, aby usunął szkic i najpierw przygotował szkic za ${at(
        'pl'
      )}.`,
    },
  };
}

export interface BeforeSource {
  schedule: string;
  /** The month of its source, whose draft takes this one's amount. */
  takenBy: string;
  words: PageWords;
}

/** A month before the source's own: there is nothing on the account yet. */
export function beforeSource(
  month: string,
  s: { name: string; sourceName: string; sourceDate: string }
): BeforeSource {
  const takenBy = s.sourceDate.slice(0, 7);
  const at = (l: 'en' | 'vi' | 'pl') =>
    [monthIn(month, l), dayIn(s.sourceDate, l), monthIn(takenBy, l)] as const;
  const [en, vi, pl] = [at('en'), at('vi'), at('pl')];
  return {
    schedule: s.name,
    takenBy,
    words: {
      en: `Nothing is drafted for ${s.name} for ${en[0]}: ${s.sourceName} is dated ${en[1]}. The draft for ${en[2]} takes it.`,
      vi: `Không lập phân bổ của ${s.name} cho tháng ${vi[0]}: ${s.sourceName} có ngày ${vi[1]}. Bản nháp của tháng ${vi[2]} sẽ gồm cả phần này.`,
      pl: `Dla ${s.name} nic nie jest przygotowywane za ${pl[0]}: ${s.sourceName} ma datę ${pl[1]}. Obejmie to szkic za ${pl[2]}.`,
    },
  };
}
