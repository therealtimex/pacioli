import type { WrongAmountLine, WrongAmountList } from '../../src/lib/view';

/** agent-tools/wrongAmounts.ts. Made-up documents and amounts. */
export const WRONG_OPEN: WrongAmountLine = {
  state: 'open',
  receipts: ['PREC-1012'],
  documents: ['PINV-1031'],
  entries: [],
  possible: [],
  words: {
    en: 'Goods of PREC-1012: part of the VAT or discount on PINV-1031 is in the wrong place in the books. In 2026, 632 - Giá vốn hàng bán is 30,000 đồng too low. Hàng 1 in Stores: 3 left on 31/12/2026, worth 400,000 đồng in the books; 330,000 đồng is right. Goods received, not yet invoiced (3389) has 40,000 đồng too little on its debit side for PREC-1012.',
    vi: 'Hàng của PREC-1012: một phần thuế GTGT hoặc chiết khấu trên PINV-1031 đang ghi sai chỗ trong sổ. Trong năm 2026, 632 - Giá vốn hàng bán thấp hơn số đúng 30.000 đồng. Hàng 1 tại Stores: còn 3 vào ngày 31/12/2026, giá trị trên sổ 400.000 đồng; số đúng là 330.000 đồng. Hàng đã nhận, chưa có hóa đơn (3389) thiếu 40.000 đồng bên Nợ đối với PREC-1012.',
    pl: 'Towar z PREC-1012: część VAT lub rabatu z PINV-1031 jest w księgach w niewłaściwym miejscu. W okresie 2026 konto 632 - Giá vốn hàng bán jest za niskie o 30\u00a0000 đồng. Hàng 1 w Stores: 31/12/2026 zostało 3, w księgach 400\u00a0000 đồng; prawidłowo 330\u00a0000 đồng. Towary otrzymane, jeszcze niezafakturowane (3389) mają o 40\u00a0000 đồng za mało po stronie Wn dla PREC-1012.',
  },
};
export const WRONG_MAYBE: WrongAmountLine = {
  state: 'open',
  receipts: ['PREC-1005'],
  documents: ['PINV-1022'],
  entries: [],
  possible: [{ name: 'JV-1004', date: '2026-12-31', text: 'HD-0099' }],
  words: {
    en: "JV-1004 (31/12/2026; “HD-0099”) may have corrected 3389 for PREC-1005 already: the amount is the same, but the receipt's number is missing. Make no further entry on 3389 for it before your accountant has looked. If it is the correction, nothing is left to do. If it isn't, 3389 is still wrong: credit 3389 for 10,000 đồng against 632 - Giá vốn hàng bán, and put PREC-1005 in the entry's reference. What follows doesn't count JV-1004. Goods of PREC-1005: part of the VAT or discount on PINV-1022 is in the wrong place in the books. In 2026, 632 - Giá vốn hàng bán is 10,000 đồng too low. Goods received, not yet invoiced (3389) has 10,000 đồng too much on its debit side for PREC-1005.",
    vi: 'JV-1004 (31/12/2026; “HD-0099”) có thể đã sửa 3389 cho PREC-1005: số tiền giống nhau nhưng thiếu số phiếu nhập. Đừng lập thêm bút toán trên 3389 cho phiếu nhập này trước khi kế toán kiểm tra. Nếu đó là bút toán sửa thì không cần làm gì thêm. Nếu không phải thì 3389 vẫn sai: hãy ghi Có 3389 10.000 đồng, đối ứng với 632 - Giá vốn hàng bán, và ghi PREC-1005 vào phần tham chiếu của bút toán. Phần sau đây chưa tính JV-1004. Hàng của PREC-1005: một phần thuế GTGT hoặc chiết khấu trên PINV-1022 đang ghi sai chỗ trong sổ. Trong năm 2026, 632 - Giá vốn hàng bán thấp hơn số đúng 10.000 đồng. Hàng đã nhận, chưa có hóa đơn (3389) thừa 10.000 đồng bên Nợ đối với PREC-1005.',
    pl: 'JV-1004 (31/12/2026; “HD-0099”): możliwe, że 3389 dla PREC-1005 jest już tym skorygowane. Kwota jest ta sama, ale brakuje numeru przyjęcia. Nie rób kolejnych zapisów na 3389 dla tego przyjęcia, zanim księgowy tego nie sprawdzi. Jeśli to korekta, nie trzeba nic więcej robić. Jeśli nie, 3389 jest nadal błędne: uznaj 3389 kwotą 10\u00a0000 đồng w korespondencji z 632 - Giá vốn hàng bán i podaj PREC-1005 w polu referencji zapisu. To, co poniżej, nie uwzględnia JV-1004. Towar z PREC-1005: część VAT lub rabatu z PINV-1022 jest w księgach w niewłaściwym miejscu. W okresie 2026 konto 632 - Giá vốn hàng bán jest za niskie o 10\u00a0000 đồng. Towary otrzymane, jeszcze niezafakturowane (3389) mają o 10\u00a0000 đồng za dużo po stronie Wn dla PREC-1005.',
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
    en: 'Goods of PREC-1009: part of the VAT or discount on PINV-1027 was in the wrong place in the books. It is corrected by JV-1011 (30/12/2026).',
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
    en: "To correct the stock, the goods go out and in again on one day, in at the right value. The other account is the cost account named above, or 632 if none is named. A journal entry on the stock account doesn't change what they cost when they are sold.",
    vi: 'Để sửa hàng tồn kho, hãy xuất rồi nhập lại số hàng đó trong cùng một ngày, nhập theo giá trị đúng. Tài khoản đối ứng là tài khoản chi phí nêu trên, hoặc 632 nếu không nêu tài khoản nào. Bút toán trên tài khoản hàng tồn kho không làm thay đổi giá vốn khi bán.',
    pl: 'Aby skorygować zapas, towar wydaje się i przyjmuje ponownie tego samego dnia, po prawidłowej wartości. Konto przeciwstawne to konto kosztów podane wyżej albo 632, jeśli żadnego nie podano. Zapis na koncie zapasów nie zmienia kosztu przy sprzedaży.',
  },
  {
    en: "To correct 3389, make a journal entry between the same cost account and 3389, after the stock and on the same day, for the amount given for 3389. If it has too much on its debit side, credit 3389; if too little, debit it. Put the number of the goods receipt in the entry's reference, and make one entry for each receipt. If two cost accounts are named, your accountant shares the amount between them in that one entry.",
    vi: 'Để sửa 3389, hãy lập một bút toán giữa chính tài khoản chi phí đó và 3389, sau khi sửa hàng tồn kho và trong cùng ngày, theo số tiền nêu cho 3389. Nếu thừa bên Nợ thì ghi Có 3389; nếu thiếu thì ghi Nợ 3389. Ghi số phiếu nhập vào phần tham chiếu của bút toán, mỗi phiếu nhập một bút toán. Nếu có hai tài khoản chi phí được nêu, kế toán phân bổ số tiền giữa hai tài khoản đó ngay trong một bút toán này.',
    pl: 'Aby skorygować 3389, zrób zapis między tym samym kontem kosztów a 3389, po korekcie zapasu i tego samego dnia, na kwotę podaną dla 3389. Jeśli po stronie Wn jest za dużo, uznaj 3389; jeśli za mało, obciąż je. W polu referencji zapisu podaj numer przyjęcia i zrób osobny zapis dla każdego przyjęcia. Jeśli podano dwa konta kosztów, księgowy rozdziela kwotę między nie w tym jednym zapisie.',
  },
];
export const WRONG_LIST: WrongAmountList = {
  count: 3,
  lines: [WRONG_OPEN, WRONG_MAYBE, WRONG_CANT_TELL, WRONG_CORRECTED],
  advice: joined(STEPS),
  steps: STEPS,
};
export const WRONG_DONE: WrongAmountList = {
  count: 0,
  lines: [WRONG_CORRECTED],
  advice: null,
  steps: [],
};
