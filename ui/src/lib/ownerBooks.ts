/**
 * Task vn12 piece 7 (issues 112, 116): which of the owner's own books the
 * figures on Home lead to, from `list_accounting_books`. The book of
 * revenue and expenses when one is kept (S2b-DNSN, S2c-HKD) for all three;
 * otherwise the revenue book for income alone. A book's total may differ
 * from Home's: its form leaves some income or expenses out, so a link opens
 * a book and never says the figure is the book's.
 */
import type { BookSummary } from './accountingBooks';

export interface OwnerBooks {
  /** Holds the income: its id, or null. */
  income: string | null;
  /** Holds the expenses, so the net profit too. */
  expense: string | null;
}

export function ownerBooks(
  books: readonly Pick<BookSummary, 'id' | 'applies' | 'kept' | 'reads'>[]
): OwnerBooks {
  const kept = books.filter((b) => b.applies && b.kept === true);
  const of = (kind: string) =>
    kept.find((b) => (b.reads as { kind: string }).kind === kind)?.id ?? null;
  const expense = of('costs');
  return { income: expense ?? of('revenue'), expense };
}
