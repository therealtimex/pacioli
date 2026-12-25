/**
 * Issue 293: the words for purchases of 5 million đồng or more that weren't
 * paid by bank (agent-tools/notByBank.ts): a row of the lists beside the
 * returns, and what paying in cash may cost, above the decision.
 */
import { amt, day } from './format';
import { vatPeriodWords } from './vatReturn';
import type { CashCost, NotByBank, NotByBankRow } from './view';

type T = (key: string, params?: Record<string, string | number>) => string;

/** Why the row is there, in the owner's words. */
export function reasonWords(r: NotByBankRow, t: T): string {
  const more =
    r.reason === 'paymentNamesNoBill' && !r.dueDate
      ? 'Undated'
      : r.withCash
      ? 'WithCash'
      : '';
  const words = t(`notByBank.reason.${r.reason}${more}`, {
    on: day(r.on),
    due: day(r.dueDate ?? r.on),
    account: r.account ?? '',
    amount: amt(r.vat ?? '0', 'VND'),
  });
  return r.method
    ? `${words} ${t('notByBank.method', { method: r.method })}`
    : words;
}

/** The bill, whose it is, and why; its amount apart. */
export const rowWords = (r: NotByBankRow, t: T): string =>
  t(r.invoiceNumber ? 'notByBank.rowNumbered' : 'notByBank.row', {
    bill: r.bill,
    number: r.invoiceNumber ?? '',
    party: r.party,
    day: day(r.day),
    why: reasonWords(r, t),
  });

/** Issue 298: its supplier was named as a foreign contractor too late. */
export const contractorWords = (
  r: NotByBankRow,
  lang: string,
  t: T
): string[] =>
  r.deductedIn
    ? [
        t('notByBank.contractorNow', {
          party: r.party,
          period: vatPeriodWords(r.deductedIn, lang, (n, year) =>
            t('vatReturn.changes.quarter', { n, year })
          ),
        }),
      ]
    : [];

/**
 * After a bill still in time: when it may be paid already, that a later
 * return is the one at stake, and the drafts that pay it.
 */
export function inTimeWords(r: NotByBankRow, to: string, t: T): string[] {
  const later = r.reason === 'dueSoon' && !!r.payBy && r.payBy > to;
  return [
    ...(r.maybePaid ? [t('notByBank.maybePaid')] : []),
    ...(later ? [t('notByBank.laterReturn')] : []),
    ...(r.drafts ?? []).flatMap((d) => [
      t(
        `notByBank.${d.posted ? 'posted' : d.part ? 'draftPart' : 'draft'}.${
          d.kind
        }`,
        {
          document: d.name,
          amount: amt(d.amount, 'VND'),
          date: day(d.date),
        }
      ),
      ...(d.late && d.kind !== 'cash'
        ? [
            t('notByBank.paysLate', {
              date: day(d.date),
              by: day(r.payBy),
            }),
          ]
        : []),
    ]),
  ];
}

/** How many bills for each reason, in words. */
export function reasonCounts(rows: NotByBankRow[], t: T): string {
  const bills = new Map<string, Set<string>>();
  for (const r of rows)
    bills.set(r.reason, (bills.get(r.reason) ?? new Set()).add(r.bill));
  return [...bills]
    .map(([reason, names]) =>
      t(`notByBank.count.${reason}`, { count: String(names.size) })
    )
    .join('; ');
}

/** The unpaid bills without a due date, said once for all of them. */
export function toCheckParts(view: NotByBank) {
  const undated = (r: NotByBankRow) =>
    r.reason === 'noDueDate' && !r.paidBy.length;
  return {
    rows: view.toCheck.filter((r) => !undated(r)),
    undated: view.toCheck.filter(undated),
  };
}

export const hasNotByBank = (v: NotByBank | null | undefined): boolean =>
  !!v &&
  (!!v.unread ||
    v.off.rows.length + v.back.rows.length + v.toCheck.length > 0 ||
    !!v.inTime?.rows.length ||
    !!v.namesNoBill?.length ||
    !!v.answered?.length);

/** Cash to a supplier that names no bill, with its payments. */
export const unnamedWords = (
  r: NonNullable<NotByBank['namesNoBill']>[number],
  t: T
): string =>
  t(r.unclear ? 'notByBank.namesNoBillUnclear' : 'notByBank.namesNoBillRow', {
    party: r.party,
    amount: amt(r.amount, 'VND'),
    on: day(r.on),
    documents: r.paidBy.map((p) => p.name).join(', '),
  });

/** One document's costs, or a whole batch's, added up. */
export function sumCashCosts(costs: CashCost[]) {
  const sum = (key: 'vat' | 'cost') => {
    const whole = costs.reduce((a, c) => a + BigInt(c[key] ?? '0'), 0n);
    return whole > 0n ? String(whole) : null;
  };
  return {
    bills: costs.flatMap((c) => c.bills),
    vat: sum('vat'),
    cost: sum('cost'),
    household: costs.some((c) => c.household),
    paidBefore: costs.some((c) => c.paidBefore),
  };
}

/** The sentences above the decision. */
export function cashCostWords(costs: CashCost[], t: T): string[] {
  const all = sumCashCosts(costs);
  const who = all.household ? 'Household' : '';
  return [
    ...(all.vat && all.cost
      ? [
          t('cashCost.both', {
            vat: amt(all.vat, 'VND'),
            cost: amt(all.cost, 'VND'),
          }),
        ]
      : all.vat
      ? [t('cashCost.vat', { vat: amt(all.vat, 'VND') })]
      : all.cost
      ? [t('cashCost.cost', { cost: amt(all.cost, 'VND') })]
      : []),
    ...(all.bills.some((b) => b.check)
      ? [t(all.household ? 'cashCost.checkHousehold' : 'cashCost.check')]
      : []),
    t(`cashCost.transfer${who}`),
    ...(all.paidBefore ? [t(`cashCost.part${who}`)] : []),
  ];
}
