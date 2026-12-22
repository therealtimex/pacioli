/**
 * Issue 272 (task wo1): what a costs book (S2b-DNSN, S2c-HKD) and a
 * household's yearly settlement say about payments closed for less than was
 * owed. finance-architect's words; no figure depends on them. For a company
 * what is let off may be other income (Decree 320/2025 Art. 3(3)(m)), for a
 * household revenue (Decree 68/2026 Art. 5(1)).
 */
export type WriteOffCostKind =
  /** Customers didn't pay it: a cost. */
  | 'notPaid'
  /** Suppliers or customers let it off: costs lowered (a household). */
  | 'letOff'
  /** The same, for a company. */
  | 'letOffIncome'
  /** Suppliers didn't pay it back: a cost. */
  | 'notPaidBack';

export const WRITE_OFF_COST_WORDS: Record<
  WriteOffCostKind,
  { en: string; vi: string; pl: string }
> = {
  notPaid: {
    en: "Costs include {amount} that customers didn't pay. The sale counts as revenue in full, even though this part wasn't collected. Whether it can be deducted depends on the reason: ask your accountant.",
    vi: 'Chi phí gồm {amount} mà khách hàng không trả. Tiền bán hàng vẫn được tính đủ vào doanh thu, dù phần này không thu được. Có được trừ khi tính thuế hay không còn tùy lý do: hãy hỏi kế toán.',
    pl: 'Koszty zawierają {amount}, których klienci nie zapłacili. Sprzedaż liczy się do przychodu w całości, choć ta część nie wpłynęła. To, czy można ją odliczyć, zależy od powodu: zapytaj księgowego.',
  },
  letOff: {
    en: '{amount} that suppliers or customers let off lowers the costs here. It may count as revenue instead: ask your accountant.',
    vi: 'Khoản {amount} mà nhà cung cấp hoặc khách hàng bớt cho đang được ghi giảm chi phí ở đây. Khoản này có thể phải tính vào doanh thu: hãy hỏi kế toán.',
    pl: '{amount} darowane przez dostawców lub klientów obniża tu koszty. Może to być przychód: zapytaj księgowego.',
  },
  letOffIncome: {
    en: '{amount} that suppliers or customers let off lowers the costs here. It may count as other income instead: ask your accountant.',
    vi: 'Khoản {amount} mà nhà cung cấp hoặc khách hàng bớt cho đang được ghi giảm chi phí ở đây. Khoản này có thể phải tính vào thu nhập khác: hãy hỏi kế toán.',
    pl: '{amount} darowane przez dostawców lub klientów obniża tu koszty. Może to być pozostały przychód: zapytaj księgowego.',
  },
  notPaidBack: {
    en: "Costs include {amount} that suppliers didn't pay back. Whether it can be deducted depends on the reason: ask your accountant.",
    vi: 'Chi phí gồm {amount} mà nhà cung cấp không hoàn lại. Có được trừ khi tính thuế hay không còn tùy lý do: hãy hỏi kế toán.',
    pl: 'Koszty zawierają {amount}, których dostawcy nie zwrócili. To, czy można je odliczyć, zależy od powodu: zapytaj księgowego.',
  },
};
