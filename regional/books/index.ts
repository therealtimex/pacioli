/**
 * Pacioli (#108 part 3): the accounting books the regional packs define, by
 * id, in the order they are listed. Add a country's books here (see
 * docs/statutory-forms.md, "Accounting books").
 */
import type { AccountingBookDefinition } from './types';
import {
  VN_S03A_DNN,
  VN_S03B_DNN,
  VN_S04A_DNN,
  VN_S04B_DNN,
  VN_S05_DNN,
  VN_S09_DNN,
  VN_S12_DNN,
} from './vnTT133';

export const ACCOUNTING_BOOKS: readonly AccountingBookDefinition[] = [
  VN_S03A_DNN,
  VN_S03B_DNN,
  VN_S04A_DNN,
  VN_S04B_DNN,
  VN_S05_DNN,
  VN_S09_DNN,
  VN_S12_DNN,
];

export function findBook(id: string): AccountingBookDefinition | undefined {
  return ACCOUNTING_BOOKS.find((b) => b.id === id);
}
