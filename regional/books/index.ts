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
  VN_S13_DNN,
  VN_S14_DNN,
} from './vnTT133';
import {
  VN_S1A_HKD,
  VN_S2A_HKD,
  VN_S2B_HKD,
  VN_S2C_HKD,
  VN_S2D_HKD,
  VN_S2E_HKD,
  VN_S3A_HKD,
} from './vnTT152';
import {
  VN_S1_DNSN,
  VN_S2A_DNSN,
  VN_S2B_DNSN,
  VN_S2C_DNSN,
  VN_S2D_DNSN,
  VN_S3A_DNSN,
  VN_S3B_DNSN,
  VN_S4A_DNSN,
  VN_S4B_DNSN,
  VN_S4C_DNSN,
  VN_S4D_DNSN,
} from './vnTT58';
import {
  VN_S03A_DN,
  VN_S03B_DN,
  VN_S07_DN,
  VN_S07A_DN,
  VN_S08_DN,
  VN_S21_DN,
  VN_S31_DN,
  VN_S32_DN,
  VN_S33_DN,
} from './vnTT99';

export const ACCOUNTING_BOOKS: readonly AccountingBookDefinition[] = [
  VN_S03A_DNN,
  VN_S03B_DNN,
  VN_S04A_DNN,
  VN_S04B_DNN,
  VN_S05_DNN,
  VN_S09_DNN,
  VN_S12_DNN,
  // Issue 204: the debts in a foreign currency.
  VN_S13_DNN,
  VN_S14_DNN,
  // #110 (r131): Circular 99's, for a company on it.
  VN_S03A_DN,
  VN_S03B_DN,
  VN_S07_DN,
  VN_S07A_DN,
  VN_S08_DN,
  VN_S21_DN,
  VN_S31_DN,
  VN_S32_DN,
  VN_S33_DN,
  // #112: Circular 152's household books, in its order (r131: Art. 6 and 7).
  VN_S1A_HKD,
  VN_S2A_HKD,
  VN_S2B_HKD,
  VN_S2C_HKD,
  VN_S2D_HKD,
  VN_S2E_HKD,
  VN_S3A_HKD,
  // #116 (116-2): a micro-enterprise's books, TT58, in its order.
  VN_S1_DNSN,
  VN_S2A_DNSN,
  VN_S2B_DNSN,
  VN_S2C_DNSN,
  VN_S2D_DNSN,
  VN_S3A_DNSN,
  VN_S3B_DNSN,
  VN_S4A_DNSN,
  VN_S4B_DNSN,
  VN_S4C_DNSN,
  VN_S4D_DNSN,
];

export function findBook(id: string): AccountingBookDefinition | undefined {
  return ACCOUNTING_BOOKS.find((b) => b.id === id);
}
