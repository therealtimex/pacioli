/**
 * Pacioli (#102 part 2, core2 r139; D in the split with tools-dev, plan-
 * 102-part2.md): a US corporation's book-to-tax items, shared by Form 1120
 * and Form 1120-S. Each is read from the year's books by the accounts' own
 * meaning keys (regional/forms/usCorpLines.ts, A) and carries the book side
 * only: a figure Pacioli doesn't have (tax depreciation, the charity limit,
 * capital loss limits, income not on the books) stays the preparer's. Each
 * form numbers the keys on its own Schedule M-1.
 */
import type { Fyo } from 'fyo';
import type { CorpKey } from 'regional/forms/usCorpLines';
import { deductibleMeals } from 'regional/forms/usScheduleC';
import { fromCents, toCents } from 'regional/forms/us990';
import { CorpChart, Placement, placeAccount, trialRows } from './usLines';

export const BOOK_TAX_KEYS = [
  'federalIncomeTax',
  'mealsNotDeducted',
  'entertainment',
  'finesPenalties',
  'assetDisposalBook',
  'taxExemptInterest',
  'bookDepreciation',
  // core2 r140 (agreed with tools-dev): the tax depreciation given, over
  // the books': a deduction on the return, not in the books.
  'taxDepreciation',
  // An account the company set outside the form itself (core2 r139: so
  // its book figure reaches the M-1 too).
  'outsideByCompany',
] as const;
export type BookTaxKey = typeof BOOK_TAX_KEYS[number];

/** A P&L account's year, placed by the form's numbering. */
export interface PlacedPLRow {
  account: string;
  accountNumber: string | null;
  rootType: 'Income' | 'Expense';
  /** Cents in the account's own direction: income credit, expense debit. */
  natural: bigint;
  /** undefined: on no line (unmapped). */
  place: Placement<CorpKey | 'outside'> | undefined;
}

/**
 * The year's income and expense accounts (closing entries left out, no
 * opening), each placed through the form's field and numbering.
 */
export async function placedPLRows(
  fyo: Fyo,
  chart: CorpChart,
  span: { fromDate: string; toDate: string },
  field: string,
  keyOf: (value: string) => CorpKey | 'outside' | undefined
): Promise<PlacedPLRow[]> {
  const pl = await trialRows(fyo, {
    ...span,
    bookStartOpening: false,
    excludeClosingEntries: true,
  });
  const out: PlacedPLRow[] = [];
  for (const r of pl) {
    if (r.rootType !== 'Income' && r.rootType !== 'Expense') continue;
    const dr = toCents(r.debit) - toCents(r.credit);
    const natural = r.rootType === 'Income' ? -dr : dr;
    if (natural === 0n) continue;
    out.push({
      account: r.account,
      accountNumber: r.accountNumber,
      rootType: r.rootType,
      natural,
      place: placeAccount(chart, r.account, field, keyOf),
    });
  }
  return out;
}

export interface BookTaxItem {
  key: BookTaxKey;
  /**
   * What it did to the books' income: "expense" lowered it (an M-1 add-
   * back), "income" raised it (an M-1 take-away). "deduction": on the
   * return, not in the books (core2 r140: tax depreciation over the
   * books').
   */
  side: 'expense' | 'income' | 'deduction';
  /** Positive dollars. */
  amount: string;
  /** The accounts and their book figures (meals: the whole meals). */
  accounts: { account: string; accountNumber: string | null; amount: string }[];
  /** In words, for the preparer. */
  rule: string;
  /** A figure the preparer gives before it counts (book depreciation). */
  listed?: true;
  /**
   * core2 r140: with the tax depreciation given, both figures (positive
   * dollars), on bookDepreciation and taxDepreciation.
   */
  figures?: { book: string; tax: string };
}

/**
 * core2 r140 (agreed with tools-dev): the books' depreciation, signed
 * toward the books' income (+ lowered it), from the rows placed on the
 * depreciation line. Each form reads its own line's definition.
 */
export function bookDepreciationOf(rows: readonly PlacedPLRow[]): bigint {
  let book = 0n;
  for (const r of rows)
    if (r.place && KEY_OF[r.place.key] === 'bookDepreciation')
      book += r.rootType === 'Expense' ? r.natural : -r.natural;
  return book;
}

const KEY_OF: Partial<Record<CorpKey | 'outside', BookTaxKey>> = {
  federalIncomeTax: 'federalIncomeTax',
  meals: 'mealsNotDeducted',
  entertainment: 'entertainment',
  finesPenalties: 'finesPenalties',
  assetDisposal: 'assetDisposalBook',
  taxExemptInterest: 'taxExemptInterest',
  depreciation: 'bookDepreciation',
  outside: 'outsideByCompany',
};

const RULE: Record<BookTaxKey, string> = {
  federalIncomeTax: 'federal income tax per books: never a deduction',
  mealsNotDeducted:
    'the books’ meals not deducted: the part over the year’s percent',
  entertainment: 'entertainment per books: not deductible',
  finesPenalties: 'fines and penalties per books: not deductible',
  assetDisposalBook:
    'the books’ gain or loss on an asset sold: the return takes Form 4797’s, from the tax basis (the preparer’s)',
  taxExemptInterest: 'tax-exempt interest per books: not taxable income',
  bookDepreciation:
    'the books’ depreciation, deducted as booked: a different tax figure (Form 4562) is the preparer’s',
  // Its rule is said in bookTaxItems (#143: "given" or "saved").
  taxDepreciation: '',
  outsideByCompany: 'set outside the form by the company',
};

/**
 * The book-to-tax items of placed P&L rows: one per key and side, in
 * BOOK_TAX_KEYS order. Meals: the part over `meals.percent` of the meals
 * total (the deductible part is on the form's line).
 */
export function bookTaxItems(
  rows: readonly PlacedPLRow[],
  meals: { percent: number },
  /**
   * core2 r140 (agreed with tools-dev): the year's tax depreciation in
   * cents, given. Book over tax: bookDepreciation, an expense of the
   * difference, not listed; tax over book: taxDepreciation, a deduction of
   * the difference; equal: neither. Absent: bookDepreciation listed, as
   * before.
   */
  taxDepreciation?: bigint,
  /** #143 (task set4): whether that figure was passed or the owner's saved one. */
  taxSaid: 'given' | 'saved' = 'given'
): BookTaxItem[] {
  // Signed toward the books' income: + lowered it (expense), - raised it.
  const groups = new Map<string, { key: BookTaxKey; rows: PlacedPLRow[] }>();
  for (const r of rows) {
    const key = r.place ? KEY_OF[r.place.key] : undefined;
    if (!key) continue;
    const g = `${key}|${r.rootType}`;
    if (!groups.has(g)) groups.set(g, { key, rows: [] });
    groups.get(g)!.rows.push(r);
  }
  const out: BookTaxItem[] = [];
  for (const key of BOOK_TAX_KEYS)
    for (const rootType of ['Expense', 'Income'] as const) {
      const g = groups.get(`${key}|${rootType}`);
      if (!g) continue;
      const total = g.rows.reduce((t, r) => t + r.natural, 0n);
      const signed = rootType === 'Expense' ? total : -total;
      const amount =
        key === 'mealsNotDeducted'
          ? signed - deductibleMeals(signed, meals.percent)
          : signed;
      if (amount === 0n) continue;
      if (key === 'bookDepreciation' && taxDepreciation !== undefined) continue;
      out.push({
        key,
        side: amount > 0n ? 'expense' : 'income',
        amount: fromCents(amount > 0n ? amount : -amount),
        accounts: g.rows
          .map((r) => ({
            account: r.account,
            accountNumber: r.accountNumber,
            amount: fromCents(r.natural),
          }))
          .sort((a, b) => a.account.localeCompare(b.account)),
        rule: RULE[key],
        ...(key === 'bookDepreciation' ? { listed: true as const } : {}),
      });
    }
  if (taxDepreciation === undefined) return out;
  const book = bookDepreciationOf(rows);
  const over = book - taxDepreciation;
  if (over === 0n) return out;
  const figures = {
    book: fromCents(book),
    tax: fromCents(taxDepreciation),
  };
  const key: BookTaxKey = over > 0n ? 'bookDepreciation' : 'taxDepreciation';
  const item: BookTaxItem = {
    key,
    side: over > 0n ? 'expense' : 'deduction',
    amount: fromCents(over > 0n ? over : -over),
    accounts: rows
      .filter((r) => r.place && KEY_OF[r.place.key] === 'bookDepreciation')
      .map((r) => ({
        account: r.account,
        accountNumber: r.accountNumber,
        amount: fromCents(r.natural),
      }))
      .sort((a, b) => a.account.localeCompare(b.account)),
    rule:
      key === 'bookDepreciation'
        ? `the books’ depreciation less the tax depreciation ${taxSaid} (Form 4562): deducted in the books, not on the return`
        : `the tax depreciation ${taxSaid} (Form 4562) less the books’ depreciation: deducted on the return, not in the books`,
    figures,
  };
  // In BOOK_TAX_KEYS order: after the keys before it.
  const at = out.findIndex(
    (b) => BOOK_TAX_KEYS.indexOf(b.key) > BOOK_TAX_KEYS.indexOf(key)
  );
  out.splice(at === -1 ? out.length : at, 0, item);
  return out;
}
