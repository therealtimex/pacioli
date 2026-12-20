/**
 * A cash bridge step's label in the packs' two languages (#241 follow-up:
 * a Vietnamese print said the steps in English).
 *
 * get_cash_bridge labels each step with its cash flow line's English label
 * (CASH_FLOW_LINES), or with the label a setting or pack gives the line.
 * The Vietnamese words are the cash flow page's (ui/src/locales/vi.ts,
 * `cf.line.<key>`, `cf.operatingTotal`, `cf.unclassified`,
 * `cf.exchangeEffect`); testBoardSummary241 reads that file and checks
 * every word here is the page's, so the two never drift apart.
 */
import { CASH_FLOW_LINES } from 'models/statements/classification';
import type { Words } from './lines';

const w = (en: string, vi: string): Words => ({ en, vi });

export const STEP_WORDS_VI: Record<string, string> = {
  depreciation: 'Khấu hao TSCĐ',
  provisions: 'Các khoản dự phòng',
  unrealisedExchange: 'Chênh lệch tỷ giá chưa thực hiện',
  unrealisedExchangeOnCash: 'Chênh lệch tỷ giá chưa thực hiện của tiền',
  realisedExchange:
    'Chênh lệch tỷ giá đã thực hiện của các khoản vay, cho vay và đầu tư',
  realisedExchangeOnCash: 'Chênh lệch tỷ giá đã thực hiện của tiền',
  disposalGainLoss: 'Lãi, lỗ thanh lý, nhượng bán TSCĐ',
  restrictedLongLivedContributions: 'Khoản tài trợ hạn chế cho tài sản dài hạn',
  receivables: 'Phải thu khách hàng',
  otherReceivables: 'Phải thu khác, tạm ứng và ký quỹ',
  inventories: 'Hàng tồn kho',
  prepaid: 'Chi phí trả trước',
  payables: 'Phải trả người bán',
  taxes: 'Thuế và các khoản phải nộp',
  employees: 'Phải trả người lao động',
  accruals: 'Chi phí phải trả',
  otherPayables: 'Phải trả khác',
  temporary: 'Tài khoản tạm (số dư đầu kỳ)',
  fixedAssets: 'Tài sản cố định',
  fixedAssetDisposals:
    'Tiền thu từ thanh lý, nhượng bán TSCĐ, BĐSĐT và các tài sản dài hạn khác',
  investments: 'Đầu tư',
  loansGiven: 'Cho vay',
  restrictedLongLivedReceipts:
    'Tiền thu từ khoản tài trợ hạn chế cho tài sản dài hạn',
  borrowings: 'Vay',
  ownerContributions: 'Vốn góp của chủ sở hữu',
  distributions: 'Rút vốn và chia lợi nhuận',
  otherEquity: 'Biến động vốn khác',
  // The bridge's own steps, which are no CASH_FLOW_LINES line.
  operating: 'Lưu chuyển tiền thuần từ hoạt động kinh doanh',
  unclassified: 'Chưa phân loại',
  exchangeEffect: 'Ảnh hưởng của thay đổi tỷ giá đến tiền',
};

const STANDARD = new Map(CASH_FLOW_LINES.map((l) => [l.key, l.label]));
const OWN = new Set(['operating', 'unclassified', 'exchangeEffect']);

/**
 * A step's label: in Vietnamese the page's words when the step carries its
 * line's standard label (or is one of the bridge's own steps); a label a
 * setting or pack gave the line is that label in both languages.
 */
export function stepWords(line: string, label: string): Words {
  const vi = STEP_WORDS_VI[line];
  const standard = OWN.has(line) || STANDARD.get(line) === label;
  return vi && standard ? w(label, vi) : w(label, label);
}
