/**
 * Issue 293, part 2: what a person can answer about a purchase bill of the
 * lists beside the returns: when it was due, or how it was paid
 * (POST /api/approvals/purchase-payment-answer).
 */
import type { InjectionKey } from 'vue';
import { amt, day } from './format';
import { addDays } from './periodClose';
import type { NotByBank, NotByBankRow } from './view';

type T = (key: string, params?: Record<string, string | number>) => string;
/** An answer, but for who gives it. */
export interface PurchaseAnswerBody {
  about: 'dueDate' | 'payment';
  answer: string;
  bills: { invoice: string; day: string; dueDate?: string }[];
  daysAfter?: number;
  payment?: { schemaName: string; name: string };
  day?: string;
  inWriting?: boolean;
  papers?: string;
}
/** The page's: sends it. Null when it was saved, else why not, in words. */
export const ANSWER_PURCHASE: InjectionKey<
  (answer: PurchaseAnswerBody) => Promise<string | null>
> = Symbol('answer-purchase');
export type AnsweredBill = NonNullable<NotByBank['answered']>[number];

/** Bills in one answer, as the server has it (answerPurchasePayment.ts). */
export const MOST_BILLS = 100;

/** These need papers, a day and a person (Decree 181/2025 Art. 26(2)). */
export const WITH_PAPERS = [
  'setOffGoods',
  'setOffDebt',
  'thirdParty',
  'employee',
] as const;
export const HOW_PAID = ['bank', 'cash', ...WITH_PAPERS] as const;
export type HowPaid = typeof HOW_PAID[number];
export const needsPapers = (how: string): boolean =>
  (WITH_PAPERS as readonly string[]).includes(how);

/** What a row asks, if anything; a due date matters to the VAT only. */
export function asks(
  r: NotByBankRow,
  of: 'vat' | 'cost'
): 'payment' | 'dueDate' | null {
  if (r.reason === 'otherAccount')
    return r.paidBy.length && !r.withCash ? 'payment' : null;
  return of === 'vat' &&
    ['noDueDate', 'pastDue', 'dueSoon', 'paymentNamesNoBill'].includes(r.reason)
    ? 'dueDate'
    : null;
}

export interface DueBill {
  invoice: string;
  number: string | null;
  day: string;
  total: string;
}
/** Of the same supplier, the bills without a due date, each once. */
export function undatedOf(rows: NotByBankRow[], r: NotByBankRow): DueBill[] {
  const same = (o: NotByBankRow) =>
    o.party === r.party &&
    (o.bill === r.bill || (asks(o, 'vat') === 'dueDate' && !o.dueDate));
  const bills = new Map<string, DueBill>();
  for (const o of [r, ...rows.filter(same)])
    if (!bills.has(o.bill))
      bills.set(o.bill, {
        invoice: o.bill,
        number: o.invoiceNumber,
        day: o.day,
        total: o.total,
      });
  return [...bills.values()];
}

export const dueAfter = (d: string, days: number): string => addDays(d, days);
/** Whole days, as typed; null for anything else. */
export function wholeDays(text: string): number | null {
  const n = Number(text.trim());
  return /^\d{1,4}$/.test(text.trim()) && n <= 3650 ? n : null;
}

/** An answered bill, whose it is, what was answered, and by whom. */
export function answeredWords(a: AnsweredBill, t: T): string {
  const rest = a.about === 'restInCash';
  return t('purchaseAnswer.answeredRow', {
    bill: a.bill,
    party: a.party,
    day: day(a.day),
    said: t(`purchaseAnswer.said.${rest ? a.about : a.answer}`, {
      due: day(a.dueDate ?? a.day),
      on: day((rest ? a.paidOn : a.countsFrom) ?? a.day),
      bills: (a.settled ?? []).join(', '),
      document: a.payment?.name ?? '',
      amount: amt(a.amount ?? '0', 'VND'),
    }),
    by: t(
      a.kind === 'delegate'
        ? 'purchaseAnswer.byDelegate'
        : 'purchaseAnswer.byPerson',
      { by: a.by }
    ),
  });
}
