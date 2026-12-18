/**
 * Pacioli (#110, core2 r131): Circular 99/2025's accounting books (sổ kế
 * toán, Phụ lục III) for a company on Circular 99 (organization type
 * `tt99`), on the engine Circular 133's books use.
 *
 * Art. 12(2): an enterprise "tham khảo để áp dụng" the forms of Phụ lục
 * III, and may design its own if its internal accounting rules say so;
 * otherwise it applies them as printed. Phụ lục III lists 41 forms for the
 * four bookkeeping systems. This round builds the general journal
 * system's journal and ledger, the cash and deposit books, the fixed asset
 * register and the receivables and payables book: the books Circular
 * 133's seven are. Each form, as printed (the forms' PDFs, Phụ lục III),
 * has Circular 133's columns, letters and fixed rows, so each book here is
 * Circular 133's reading under Circular 99's code, name and basis:
 *
 * - S03a-DN Sổ Nhật ký chung (TT133 S03a-DNN);
 * - S03b-DN Sổ Cái, general journal system (S03b-DNN);
 * - S07-DN Sổ quỹ tiền mặt (S04a-DNN);
 * - S07a-DN Sổ kế toán chi tiết quỹ tiền mặt (S04b-DNN);
 * - S08-DN Sổ tiền gửi không kỳ hạn (S05-DNN, "Sổ tiền gửi ngân hàng"
 *   there);
 * - S21-DN Sổ tài sản cố định (S09-DNN);
 * - S31-DN Sổ chi tiết thanh toán với người mua (người bán) (S12-DNN).
 *
 * Not built (listed in docs/statutory-forms.md): the other systems' books
 * (S01, S02a–S02c2, S04a/S04b and S05: Nhật ký – Sổ Cái, Chứng từ ghi sổ,
 * Nhật ký – Chứng từ), the special journals S03a1–S03a4, S06 (a trial
 * balance: get_trial_balance), and S10–S12, S22, S23, S32–S38, S41a–S45,
 * S51, S52 and S61–S63.
 */
import type { Label } from '../forms/types';
import type { AccountingBookDefinition } from './types';
import {
  SECONDARY as TT133_SECONDARY,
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

const L = (local: string, en: string): Label => ({ local, en });

const BASIS = 'Thông tư 99/2025/TT-BTC, Điều 12 khoản 2, Phụ lục III';
const SOURCE: AccountingBookDefinition['source'] = {
  text: 'Thông tư 99/2025/TT-BTC (27/10/2025), Phụ lục III with its forms as printed (PDF), as reproduced on expertis.vn',
  url: 'https://expertis.vn/van-ban/phu-luc-iii-thong-tu-99-2025-tt-btc/',
  kind: 'secondary',
};
const SECONDARY =
  "Layout read from a reproduction of TT99 Phụ lục III and its forms (expertis.vn), not from the Official Gazette: secondary. Art. 12(2): the forms are for reference; a company whose internal accounting rules change them keeps its own, otherwise these. The form has Circular 133's columns, letters and fixed rows, so the book reads as Circular 133's did.";
const APPLIES: AccountingBookDefinition['appliesTo'] = {
  country: 'Vietnam',
  accountCodes: ['911', '4212'],
  organizationTypes: ['tt99'],
};

/** Circular 133's form codes in a note, as Circular 99 numbers them. */
const CODES: [string, string][] = [
  ['S03a-DNN', 'S03a-DN'],
  ['S03b-DNN', 'S03b-DN'],
  ['S04a-DNN', 'S07-DN'],
  ['S04b-DNN', 'S07a-DN'],
  ['S05-DNN', 'S08-DN'],
  ['S09-DNN', 'S21-DN'],
  ['S12-DNN', 'S31-DN'],
  ['S13-DNN', 'S32-DN'],
  ['S14-DNN', 'S33-DN'],
];
const recode = (note: string) =>
  CODES.reduce((n, [a, b]) => n.split(a).join(b), note);

const tt99 = (
  from: AccountingBookDefinition,
  id: string,
  form: string,
  name?: Label
): AccountingBookDefinition => ({
  ...from,
  id,
  ...(name ? { name } : {}),
  basis: `${BASIS} (Mẫu số ${form})`,
  source: SOURCE,
  status: 'preview',
  statusNote: `${SECONDARY}${recode(
    from.statusNote.replace(TT133_SECONDARY, '')
  )}`,
  appliesTo: APPLIES,
});

export const VN_S03A_DN = tt99(VN_S03A_DNN, 'VN-S03a-DN', 'S03a-DN');
export const VN_S03B_DN = tt99(VN_S03B_DNN, 'VN-S03b-DN', 'S03b-DN');
export const VN_S07_DN = tt99(VN_S04A_DNN, 'VN-S07-DN', 'S07-DN');
export const VN_S07A_DN = tt99(VN_S04B_DNN, 'VN-S07a-DN', 'S07a-DN');
export const VN_S08_DN = tt99(
  VN_S05_DNN,
  'VN-S08-DN',
  'S08-DN',
  L('Sổ tiền gửi không kỳ hạn', 'Non-term deposits book')
);
export const VN_S21_DN = tt99(VN_S09_DNN, 'VN-S21-DN', 'S21-DN');
export const VN_S31_DN = tt99(VN_S12_DNN, 'VN-S31-DN', 'S31-DN');
/** Issue 204: S13-DNN's layout, numbered as Circular 99 does. */
export const VN_S32_DN = tt99(VN_S13_DNN, 'VN-S32-DN', 'S32-DN');
/** Issue 204: S14-DNN's layout; Circular 99 adds 244 and 344. */
const S33 = tt99(VN_S14_DNN, 'VN-S33-DN', 'S33-DN');
export const VN_S33_DN: AccountingBookDefinition = {
  ...S33,
  statusNote: S33.statusNote.replace(
    'For 136, 138, 141, 334, 336 and 338',
    'For 136, 138, 141, 244, 334, 336, 338 and 344'
  ),
  reads: {
    kind: 'foreignDebts',
    accounts: ['136', '138', '141', '244', '334', '336', '338', '344'],
  },
};
