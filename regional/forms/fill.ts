/**
 * core2 r127 item 4 (the bookkeeper's v0.4.8 note): a line Pacioli leaves
 * empty says who fills it, in words, where its figures would be: in the
 * result (`fill`), the CSV and the PDF, so the row doesn't read 0 / 0.
 * The words follow the line's reason (B09-DNN's and B09-DN's outlines and
 * tables share these reasons); a section heading has none.
 */
import type { Label } from './types';

const L = (local: string, en: string): Label => ({ local, en });

/** The words for a line with no source, from its reason; none for others. */
export function fillFor(reason: string): Label | undefined {
  if (/Narrative: for the accountant to write/.test(reason))
    return L(
      'Kế toán viết phần thuyết minh này.',
      'The accountant writes this note.'
    );
  if (/A table Pacioli does not fill yet/.test(reason))
    return L(
      'Kế toán lập bảng này; Pacioli chưa lập.',
      'The accountant prepares this table; Pacioli does not fill it yet.'
    );
  if (/Pacioli knows only the related parties marked for tax/.test(reason))
    return L(
      'Kế toán điền; Pacioli chỉ biết các bên liên kết đã đánh dấu cho thuế, và chưa dùng ở đây.',
      'The accountant fills this in; Pacioli knows only the related parties marked for tax, and does not read them here.'
    );
  if (
    /each party holding 10% or more of the total is for the accountant/.test(
      reason
    )
  )
    return L(
      'Kế toán điền chi tiết; Pacioli cho số tổng.',
      'The accountant fills in the detail; Pacioli gives the total.'
    );
  // Task vn10 (#108, #110): the other lines a note leaves empty.
  if (/keeps no term/.test(reason))
    return L(
      'Kế toán điền; Pacioli không theo dõi kỳ hạn, nên số này đang nằm ở phần ngắn hạn.',
      'The accountant fills this in; Pacioli keeps no due dates, so the amount is in the short-term part.'
    );
  if (/does not classify (debts|payables) as/.test(reason))
    return L(
      'Kế toán điền; Pacioli không xác định nợ quá hạn hay nợ khó đòi ở đây.',
      'The accountant fills this in; Pacioli does not tell overdue or doubtful debts here.'
    );
  if (/does not tell a deposit of up to 3 months/.test(reason))
    return L(
      'Kế toán điền; Pacioli không tách tiền gửi có kỳ hạn gốc không quá 3 tháng.',
      'The accountant fills this in; Pacioli does not separate deposits of up to 3 months.'
    );
  if (/(no sub-account for|no account per kind of)/.test(reason))
    return L(
      'Kế toán điền chi tiết; hệ thống tài khoản không có tài khoản riêng, số này nằm trong dòng tổng.',
      'The accountant fills in the detail; the chart has no account of its own for it, so it is in the total.'
    );
  if (/keeps interest inside 635/.test(reason))
    return L(
      'Kế toán điền theo hồ sơ vay; lãi vay đang nằm chung trong TK 635.',
      'The accountant fills this in from the loan records; interest is inside account 635.'
    );
  if (/items of 10% or more are for the accountant/.test(reason))
    return L(
      'Kế toán điền chi tiết; Pacioli cho số tổng.',
      'The accountant fills in the detail; Pacioli gives the total.'
    );
  if (/sale of investment property is inside 511/.test(reason))
    return L(
      'Kế toán điền; doanh thu và giá vốn bán bất động sản đầu tư nằm trong TK 511 và 632.',
      'The accountant fills this in; the sale of investment property is inside accounts 511 and 632.'
    );
  if (/a tax the State owes is a negative balance/.test(reason))
    return L(
      'Kế toán điền; thuế Nhà nước còn phải trả lại đang là số âm ở phần a).',
      'The accountant fills this in; a tax the State owes shows as a negative in part a).'
    );
  // Task vn10 (#108): B09-DNN V.4 and V.6.
  if (/does not record what is pledged/.test(reason))
    return L(
      'Kế toán điền; Pacioli không ghi nhận tài sản thế chấp, cầm cố.',
      'The accountant fills this in; Pacioli does not record what is pledged.'
    );
  if (/does not judge the condition of stock/.test(reason))
    return L(
      'Kế toán điền; Pacioli không đánh giá phẩm chất hàng tồn kho.',
      'The accountant fills this in; Pacioli does not judge the condition of stock.'
    );
  if (/does not measure a fall in value of property/.test(reason))
    return L(
      'Kế toán điền; Pacioli không tính tổn thất do suy giảm giá trị.',
      'The accountant fills this in; Pacioli does not measure a fall in value.'
    );
  if (/does not list fully depreciated property/.test(reason))
    return L(
      'Kế toán điền theo sổ tài sản cố định.',
      'The accountant fills this in from the asset register.'
    );
  // Task vn10 (#110): B09-DN's other tables.
  if (/does not keep fair or recoverable values/.test(reason))
    return L(
      'Kế toán điền; Pacioli không theo dõi giá trị hợp lý hay giá trị có thể thu hồi.',
      'The accountant fills this in; Pacioli does not keep fair or recoverable values.'
    );
  if (/2292 holds the provision for every investment/.test(reason))
    return L(
      'Kế toán điền; TK 2292 dùng chung cho mọi khoản đầu tư, số này đang nằm ở phần c).',
      'The accountant fills this in; account 2292 covers every investment, and is under c).'
    );
  if (/2293 provides for receivables of every kind/.test(reason))
    return L(
      'Kế toán điền; TK 2293 dùng chung cho mọi khoản phải thu.',
      'The accountant fills this in; account 2293 covers every kind of receivable.'
    );
  if (/does not set deferred tax assets off/.test(reason))
    return L(
      'Kế toán điền; Pacioli không bù trừ thuế thu nhập hoãn lại.',
      'The accountant fills this in; Pacioli does not set deferred tax off.'
    );
  if (/does not tell restricted cash/.test(reason))
    return L(
      'Kế toán điền; Pacioli không tách tiền bị hạn chế sử dụng, nên số này đang nằm ở V.1.',
      'The accountant fills this in; Pacioli does not separate restricted cash, so it is in V.1.'
    );
  if (/counts as a decrease and an increase/.test(reason))
    return L(
      'Được tính cả vào cột giảm và cột tăng; kế toán xem lại.',
      'Counted as both a decrease and an increase; the accountant reviews it.'
    );
  if (/does not translate statements kept in another currency/.test(reason))
    return L(
      'Kế toán điền; Pacioli không chuyển đổi báo cáo tài chính lập bằng ngoại tệ.',
      'The accountant fills this in; Pacioli does not translate statements kept in another currency.'
    );
  const table = /Pacioli fills this table: ([A-Z0-9.-]+?)\.(?: |$)/.exec(
    reason
  );
  if (table) return L(`Xem ${table[1]}.`, `See ${table[1]}.`);
  return undefined;
}
