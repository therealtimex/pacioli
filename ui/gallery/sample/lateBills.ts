import type { LateBill } from '../../src/lib/view';

/** Issue 301: agent-tools/lateBills.ts. Made-up documents and amounts. */
export const LATE_OPEN: LateBill = {
  document: 'PINV-1042',
  state: 'open',
  entries: [],
  words: {
    en: "PINV-1042 of 30/12/2026 took 40,000 đồng off the costs of its own year for goods that left on 02/01/2027 or later, in another year. It belongs to the year they left. Ask your AI agent to draft the entries that move it. If a return for the bill's year is filed already, ask your accountant first.",
    vi: 'PINV-1042 ngày 30/12/2026 giảm 40.000 đồng chi phí của năm trên hóa đơn cho hàng xuất kho từ ngày 02/01/2027, thuộc năm sau. Số này phải tính vào năm hàng xuất kho. Hãy yêu cầu trợ lý AI soạn các bút toán chuyển số này. Nếu đã nộp tờ khai của năm trên hóa đơn, hãy hỏi kế toán trước.',
    pl: 'PINV-1042 z 30/12/2026 zmniejsza o 40\u00a0000 đồng koszty swojego roku za towar wydany od 02/01/2027, czyli w innym roku. Ta kwota należy do roku wydania. Poproś agenta AI o przygotowanie zapisów, które ją przeniosą. Jeśli zeznanie za rok faktury jest już złożone, najpierw zapytaj księgowego.',
  },
};
export const LATE_WAITING: LateBill = {
  document: 'PINV-1043',
  state: 'waiting',
  entries: ['JV-1007', 'JV-1008'],
  words: {
    en: 'PINV-1043 of 31/12/2026 put 1,200,000 đồng on the costs of its own year for goods that left on 04/01/2027 or later, in another year. It belongs to the year they left. The entries that move it are drafted and not posted yet: JV-1007, JV-1008.',
    vi: 'PINV-1043 ngày 31/12/2026 ghi 1.200.000 đồng vào chi phí của năm trên hóa đơn cho hàng xuất kho từ ngày 04/01/2027, thuộc năm sau. Số này phải tính vào năm hàng xuất kho. Các bút toán chuyển số này đã soạn nhưng chưa ghi sổ: JV-1007, JV-1008.',
    pl: 'PINV-1043 z 31/12/2026 zwiększa o 1\u00a0200\u00a0000 đồng koszty swojego roku za towar wydany od 04/01/2027, czyli w innym roku. Ta kwota należy do roku wydania. Zapisy, które ją przenoszą, są przygotowane, ale jeszcze niezaksięgowane: JV-1007, JV-1008.',
  },
};
