/**
 * Issue 301: the suppliers' bills whose part for goods that
 * left in a later financial year is still in their own year's costs. Month
 * end, 03/TNDN and a household's settlement name them until the entries of
 * draft_late_bill_entries are posted. Read-only.
 */
import type { Fyo } from 'fyo';
import { yearMovePlans } from 'models/inventory/yearMove';
import type { YearMovePlan } from 'models/inventory/yearMove';
import {
  liveYearMoves,
  yearMoveEntries,
  yearMoveOf,
  yearMovesWithoutStock,
} from 'models/inventory/yearMoveEntries';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import { householdAmountWords } from 'regional/vnHouseholdTax';
import type { HouseholdWords } from 'regional/vnHouseholdTax';
import type { Money } from 'pesa';
import { companyCurrency } from './helpers';
import { moneyToString } from './money';
import { dateWords } from './packs/lines';

export type LateBillState =
  /** Nobody has drafted the entries. */
  | 'open'
  /** They are drafted, and not all posted. */
  | 'waiting'
  /** One was cancelled, the others stand. */
  | 'incomplete'
  /** An older Pacioli posted one, without the goods' value. */
  | 'olderVersion'
  /** Only goods the entries leave out: they had moved or been made into others. */
  | 'accountant';

export interface LateBill {
  document: string;
  date: string;
  /** What its year's costs have too much of (below zero: too little). */
  amount: string;
  /** Of it, what the entries can't move. */
  notMoved: string;
  /** The first day any of the goods left in a later year. */
  leftFrom: string;
  state: LateBillState;
  /** The entries that aren't cancelled. */
  entries: string[];
  words: HouseholdWords;
}

const RAISED: HouseholdWords = {
  en: '{bill} of {date} put {amount} on the costs of its own year for goods that left on {left} or later, in another year. It belongs to the year they left.',
  vi: '{bill} ngày {date} ghi {amount} vào chi phí của năm trên hóa đơn cho hàng xuất kho từ ngày {left}, thuộc năm sau. Số này phải tính vào năm hàng xuất kho.',
  pl: '{bill} z {date} zwiększa o {amount} koszty swojego roku za towar wydany od {left}, czyli w innym roku. Ta kwota należy do roku wydania.',
};
const LOWERED: HouseholdWords = {
  en: '{bill} of {date} took {amount} off the costs of its own year for goods that left on {left} or later, in another year. It belongs to the year they left.',
  vi: '{bill} ngày {date} giảm {amount} chi phí của năm trên hóa đơn cho hàng xuất kho từ ngày {left}, thuộc năm sau. Số này phải tính vào năm hàng xuất kho.',
  pl: '{bill} z {date} zmniejsza o {amount} koszty swojego roku za towar wydany od {left}, czyli w innym roku. Ta kwota należy do roku wydania.',
};
const STATE: Record<Exclude<LateBillState, 'accountant'>, HouseholdWords> = {
  open: {
    en: "Ask your AI agent to draft the entries that move it. If a return for the bill's year is filed already, ask your accountant first.",
    vi: 'Hãy yêu cầu trợ lý AI soạn các bút toán chuyển số này. Nếu đã nộp tờ khai của năm trên hóa đơn, hãy hỏi kế toán trước.',
    pl: 'Poproś agenta AI o przygotowanie zapisów, które ją przeniosą. Jeśli zeznanie za rok faktury jest już złożone, najpierw zapytaj księgowego.',
  },
  waiting: {
    en: 'The entries that move it are drafted and not posted yet: {entries}.',
    vi: 'Các bút toán chuyển số này đã soạn nhưng chưa ghi sổ: {entries}.',
    pl: 'Zapisy, które ją przenoszą, są przygotowane, ale jeszcze niezaksięgowane: {entries}.',
  },
  olderVersion: {
    en: 'An older version of Pacioli posted {entries} without changing the value of the goods. Cancel them, the last one first, then have them drafted again.',
    vi: 'Một phiên bản Pacioli cũ đã ghi sổ {entries} mà không điều chỉnh giá trị hàng tồn kho. Hãy hủy từ bút toán cuối trở lên, rồi soạn lại.',
    pl: 'Starsza wersja Pacioli zaksięgowała {entries} bez zmiany wartości towaru. Anuluj te zapisy, zaczynając od ostatniego, i przygotuj je ponownie.',
  },
  incomplete: {
    en: 'Of the entries that move it, not all stand. Still there: {entries}. Cancel them, the last one first, then have them drafted again.',
    vi: 'Các bút toán chuyển số này không còn đủ. Còn lại: {entries}. Hãy hủy từ bút toán cuối trở lên, rồi soạn lại tất cả.',
    pl: 'Z zapisów, które ją przenoszą, nie wszystkie pozostały. Nadal są: {entries}. Anuluj je, zaczynając od ostatniego, i przygotuj wszystkie ponownie.',
  },
};
const NOT_MOVED: HouseholdWords = {
  en: "Pacioli can't move {amount} of it, because those goods had been moved to another warehouse or made into others first. Give the bill to the accountant.",
  vi: 'Pacioli không chuyển được {amount} trong số đó, vì hàng đã chuyển sang kho khác hoặc đã dùng để làm ra hàng khác trước đó. Hãy đưa hóa đơn cho kế toán.',
  pl: 'Pacioli nie może przenieść z niej {amount}, bo ten towar wcześniej przesunięto do innego magazynu albo zużyto do wytworzenia innego. Przekaż fakturę księgowemu.',
};

/**
 * A day (YYYY-MM-DD) as each language writes it: 10 Dec 2026, 10/12/2026,
 * 10.12.2026. Never 10/12/2026 in English: in the US that is 12 October.
 */
export const dayWords = (iso: string): HouseholdWords => ({
  en: dateWords(iso, 'en'),
  vi: dateWords(iso, 'vi'),
  pl: iso.split('-').reverse().join('.'),
});

export const joinWords = (xs: HouseholdWords[]): HouseholdWords => ({
  en: xs.map((x) => x.en).join(' '),
  vi: xs.map((x) => x.vi).join(' '),
  pl: xs.map((x) => x.pl).join(' '),
});

/** An amount with its currency, as each language writes it. */
export function amountIn(fyo: Fyo, m: Money): HouseholdWords {
  const currency = companyCurrency(fyo);
  const value = moneyToString(m);
  if (currency !== 'VND')
    return {
      en: `${value} ${currency}`,
      vi: `${value} ${currency}`,
      pl: `${value} ${currency}`,
    };
  const w = householdAmountWords(value);
  return { en: `${w.en} đồng`, vi: `${w.vi} đồng`, pl: `${w.pl} đồng` };
}

async function lateBill(
  fyo: Fyo,
  plan: YearMovePlan
): Promise<LateBill | null> {
  const live = await liveYearMoves(fyo, plan.document);
  const needed = yearMoveEntries(fyo, plan).length;
  const booked = live.filter((x) => x.submitted).map((x) => x.name);
  const posted = booked.length;
  const older = await yearMovesWithoutStock(fyo, booked);
  const done =
    !older.length && (!needed || (live.length === needed && posted === needed));
  if (done && !plan.left.length) return null;
  const left = plan.left.reduce((a, x) => a.add(x.amount), fyo.pesa(0));
  const amount = done ? left : plan.amount.add(left);
  const state: LateBillState = done
    ? 'accountant'
    : older.length
    ? 'olderVersion'
    : !live.length
    ? 'open'
    : live.length < needed && posted === live.length
    ? 'incomplete'
    : 'waiting';
  const days = [
    ...(done ? [] : plan.years.map((y) => y.date)),
    ...plan.left.map((x) => x.leftOn),
  ].sort();
  const text = (m: typeof amount) => amountIn(fyo, m.abs());
  const entries = older.length ? older : live.map((x) => x.name);
  return {
    document: plan.document,
    date: plan.date,
    amount: moneyToString(amount),
    notMoved: moneyToString(left),
    leftFrom: days[0],
    state,
    entries,
    words: joinWords([
      fillReturnWords(amount.isNegative() ? LOWERED : RAISED, {
        bill: plan.document,
        date: dayWords(plan.date),
        left: dayWords(days[0]),
        amount: text(amount),
      }),
      ...(state === 'accountant'
        ? []
        : [fillReturnWords(STATE[state], { entries: entries.join(', ') })]),
      ...(plan.left.length
        ? [fillReturnWords(NOT_MOVED, { amount: text(left) })]
        : []),
    ]),
  };
}

/** One posted bill's, or null: nothing to say. */
export async function lateBillOf(
  fyo: Fyo,
  document: string
): Promise<LateBill | null> {
  const plan = await yearMoveOf(fyo, document);
  return plan ? await lateBill(fyo, plan) : null;
}

/** Those dated in the time, or whose goods left in it. */
export async function lateBills(
  fyo: Fyo,
  fromDate: string,
  toDate: string
): Promise<LateBill[]> {
  const inTime = (d: string) => d >= fromDate && d <= toDate;
  const out: LateBill[] = [];
  for (const plan of await yearMovePlans(fyo)) {
    const days = [
      plan.date,
      ...plan.years.flatMap((y) => y.parts.map((p) => p.leftOn)),
      ...plan.left.map((x) => x.leftOn),
    ];
    if (!days.some(inTime)) continue;
    const bill = await lateBill(fyo, plan);
    if (bill) out.push(bill);
  }
  return out;
}
