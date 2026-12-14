/**
 * Circular 58/2026's four micro-enterprise tax groups, as the settings
 * route gives them (sample copy, shared by the micro form's and the Tax
 * group's gallery entries; task set3).
 */
import type { MicroTaxGroupOption } from '../../src/lib/api';

/** The four groups, as the settings view gives them (Circular 58/2026). */
export const MICRO_GROUPS: MicroTaxGroupOption[] = (
  [
    [
      'revenuePercent',
      'revenuePercent',
      'VAT and CIT as a % of revenue',
      'Thuế GTGT và TNDN theo tỷ lệ % trên doanh thu',
    ],
    [
      'revenuePercent',
      'taxableIncome',
      'VAT as a % of revenue, CIT on taxable income',
      'Thuế GTGT theo tỷ lệ % trên doanh thu, TNDN trên thu nhập tính thuế',
    ],
    [
      'deduction',
      'revenuePercent',
      'VAT by deduction, CIT as a % of revenue',
      'Thuế GTGT theo phương pháp khấu trừ, TNDN theo tỷ lệ % trên doanh thu',
    ],
    [
      'deduction',
      'taxableIncome',
      'VAT by deduction, CIT on taxable income',
      'Thuế GTGT theo phương pháp khấu trừ, TNDN trên thu nhập tính thuế',
    ],
  ] as const
).map(([vat, cit, en, vi], i) => ({
  group: i + 1,
  vat,
  cit,
  article: `Thông tư 58/2026 Điều ${5 + i}`,
  books: [],
  words: { en, vi, pl: en },
}));
