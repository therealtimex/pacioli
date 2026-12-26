/**
 * Issue 309: what a comparison with the old books doesn't prove, whatever its
 * result (finance-architect). The page has the same in its own languages.
 */
const NOT_PROVEN = [
  {
    what: 'oldBooks',
    en: 'that the old books were right, or that the file is their last state: export it after the last entry and the year-end close',
    vi: 'sổ cũ đúng, hay tệp này là số liệu cuối cùng của sổ cũ: hãy xuất tệp sau bút toán cuối cùng và sau khi khóa sổ cuối năm',
  },
  {
    what: 'parties',
    en: 'what each customer, supplier or employee owes or is owed, and advances',
    vi: 'công nợ và tạm ứng của từng khách hàng, nhà cung cấp, nhân viên',
  },
  {
    what: 'openInvoices',
    en: 'which invoices are still open',
    vi: 'những hóa đơn chưa thanh toán',
  },
  {
    what: 'stockAndAssets',
    en: 'goods by item and quantity, fixed assets, and prepaid costs still to be spread',
    vi: 'hàng tồn kho theo từng mặt hàng và số lượng, tài sản cố định, chi phí trả trước còn phải phân bổ',
  },
  {
    what: 'loans',
    en: 'loans by lender and due date',
    vi: 'khoản vay theo từng bên cho vay và ngày đến hạn',
  },
  {
    what: 'foreign',
    en: 'amounts in foreign currency that weren’t given',
    vi: 'số tiền ngoại tệ chưa được cung cấp',
  },
  {
    what: 'bankAndReturns',
    en: 'the bank’s statement, and the tax returns filed: [43] of the last VAT return, and losses carried forward',
    vi: 'sao kê ngân hàng và các tờ khai thuế đã nộp: chỉ tiêu [43] của tờ khai thuế GTGT gần nhất, số lỗ được chuyển sang năm sau',
  },
] as const;
const [, ...OTHERS] = NOT_PROVEN;
const OF_PERIOD = [
  {
    what: 'oldBooks',
    en: 'that the old books were right, or that the file is their last state: export it after the last entry of the period',
    vi: 'sổ cũ đúng, hay tệp này là số liệu cuối cùng của sổ cũ: hãy xuất tệp sau bút toán cuối cùng của kỳ',
  },
  {
    what: 'twoMistakes',
    en: 'that each entry is right: two mistakes on the same account can cancel out',
    vi: 'từng bút toán đều đúng: hai sai sót trên cùng một tài khoản có thể bù trừ nhau',
  },
  ...OTHERS,
];

export const notProvenOf = (kind: 'opening' | 'period') =>
  kind === 'period' ? OF_PERIOD : NOT_PROVEN;
