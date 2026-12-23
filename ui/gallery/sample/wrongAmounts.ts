import type { WrongAmountLine, WrongAmountList } from '../../src/lib/view';

/** agent-tools/wrongAmounts.ts. Made-up documents and amounts. */
export const WRONG_OPEN: WrongAmountLine = {
  state: 'open',
  receipts: ['PREC-1012'],
  documents: ['PINV-1031'],
  entries: [],
  possible: [],
  words: {
    en: 'Goods of PREC-1012: part of the VAT or discount on PINV-1031 is in the wrong place in the books. In 2026, 632 - Giá vốn hàng bán is 40,000 đồng too low. Hàng 1 in Stores: 6 left on 31/12/2026, worth 700,000 đồng in the books; 660,000 đồng is right.',
    vi: 'Hàng của PREC-1012: một phần thuế GTGT hoặc chiết khấu trên PINV-1031 đang ghi sai chỗ trong sổ. Trong năm 2026, 632 - Giá vốn hàng bán thấp hơn số đúng 40.000 đồng. Hàng 1 tại Stores: còn 6 vào ngày 31/12/2026, giá trị trên sổ 700.000 đồng; số đúng là 660.000 đồng.',
    pl: 'Towar z PREC-1012: część VAT lub rabatu z PINV-1031 jest w księgach w niewłaściwym miejscu. W okresie 2026 konto 632 - Giá vốn hàng bán jest za niskie o 40\u00a0000 đồng. Hàng 1 w Stores: 31/12/2026 zostało 6, w księgach 700\u00a0000 đồng; prawidłowo 660\u00a0000 đồng.',
  },
};
export const WRONG_CANT_TELL: WrongAmountLine = {
  state: 'cantTell',
  receipts: ['PREC-1015', 'PREC-1018'],
  documents: ['PINV-1036', 'PINV-1040'],
  entries: [],
  possible: [],
  words: {
    en: "Pacioli can't check whether the VAT or discount is in the right place for the goods of: PREC-1015 (PINV-1036); PREC-1018 (PINV-1040).",
    vi: 'Pacioli không kiểm tra được thuế GTGT hoặc chiết khấu có nằm đúng chỗ hay không đối với hàng của: PREC-1015 (PINV-1036); PREC-1018 (PINV-1040).',
    pl: 'Pacioli nie może sprawdzić, czy VAT lub rabat jest we właściwym miejscu dla towaru z: PREC-1015 (PINV-1036); PREC-1018 (PINV-1040).',
  },
};
export const WRONG_CORRECTED: WrongAmountLine = {
  state: 'corrected',
  receipts: ['PREC-1009'],
  documents: ['PINV-1027'],
  entries: [{ name: 'JV-1011', date: '2026-12-30' }],
  possible: [],
  words: {
    en: 'Goods of PREC-1009: part of the VAT or discount on PINV-1027 was in the wrong place in the books, and JV-1011 (30/12/2026) has corrected it.',
    vi: 'Hàng của PREC-1009: một phần thuế GTGT hoặc chiết khấu trên PINV-1027 từng ghi sai chỗ trong sổ, đã được sửa bằng JV-1011 (30/12/2026).',
    pl: 'Towar z PREC-1009: część VAT lub rabatu z PINV-1027 była w księgach w niewłaściwym miejscu, co skorygowano przez JV-1011 (30/12/2026).',
  },
};
const joined = (all: WrongAmountList['steps']) => ({
  en: all.map((x) => x.en).join(' '),
  vi: all.map((x) => x.vi).join(' '),
  pl: all.map((x) => x.pl).join(' '),
});
const STEPS: WrongAmountList['steps'] = [
  {
    en: 'Ask your accountant. If they have corrected it within this period already, nothing is left to do. If a return for 2026 is filed already, ask your accountant before anything is changed.',
    vi: 'Hãy hỏi kế toán. Nếu kế toán đã sửa ngay trong kỳ này rồi thì không cần làm gì thêm. Nếu đã nộp tờ khai của năm 2026, hãy hỏi kế toán trước khi thay đổi.',
    pl: 'Zapytaj księgowego. Jeśli już to skorygował w tym okresie, nie trzeba nic więcej robić. Jeśli zeznanie za 2026 jest już złożone, zapytaj księgowego, zanim cokolwiek zmienisz.',
  },
  {
    en: "To correct the stock, the goods go out and in again on one day, in at the right value. A journal entry on the stock account doesn't change what they cost when they are sold.",
    vi: 'Để sửa hàng tồn kho, hãy xuất rồi nhập lại số hàng đó trong cùng một ngày, nhập theo giá trị đúng. Bút toán trên tài khoản hàng tồn kho không làm thay đổi giá vốn khi bán.',
    pl: 'Aby skorygować zapas, towar wydaje się i przyjmuje ponownie tego samego dnia, po prawidłowej wartości. Zapis na koncie zapasów nie zmienia kosztu przy sprzedaży.',
  },
];
export const WRONG_LIST: WrongAmountList = {
  count: 2,
  lines: [WRONG_OPEN, WRONG_CANT_TELL, WRONG_CORRECTED],
  advice: joined(STEPS),
  steps: STEPS,
};
export const WRONG_DONE: WrongAmountList = {
  count: 0,
  lines: [WRONG_CORRECTED],
  advice: null,
  steps: [],
};
