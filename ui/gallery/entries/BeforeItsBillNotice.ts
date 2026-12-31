import { h } from 'vue';
import BeforeItsBillNotice from '../../src/components/BeforeItsBillNotice.vue';
import type { BeforeItsBill } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

/** As agent-tools/beforeItsBill.ts words them. */
const dated: BeforeItsBill = {
  bill: 'PINV-1001',
  billDate: '2026-12-08',
  date: '2026-12-06',
  amount: '40000',
  accounts: [{ account: '632 - Giá vốn hàng bán', amount: '40000' }],
  noneLeft: false,
  again: true,
  words: {
    en: "This document is dated 6 Dec 2026, before bill PINV-1001 of 8 Dec 2026, which is already in the books. If you post it, 40,000 đồng of the bill's VAT stays on the goods left, and the stock is too high by that amount. Account 632 - Giá vốn hàng bán is too low by 40,000 đồng. You can post this document. Apart from this document, have any goods on this bill been sold or used since it was posted? If so, ask your accountant before cancelling it. If not, then have your agent cancel the bill and enter it again with the same date and VAT, the supplier's bill number and the file. If Pacioli names a later document to cancel first, follow its steps. Do this before you sell more of these goods. The bill gets a new number in Pacioli.",
    vi: 'Chứng từ này có ngày 06/12/2026, trước ngày 08/12/2026 của hóa đơn PINV-1001 đã ghi sổ. Nếu ghi sổ, 40.000 đồng thuế GTGT của hóa đơn vẫn nằm ở hàng còn lại, và giá trị tồn kho cao hơn đúng số đó. Tài khoản 632 - Giá vốn hàng bán ghi thiếu 40.000 đồng. Bạn vẫn có thể ghi sổ chứng từ này. Ngoài chứng từ này, từ khi ghi sổ hóa đơn, bạn đã bán hoặc sử dụng phần nào của số hàng trên hóa đơn chưa? Nếu có, hãy hỏi kế toán trước khi hủy hóa đơn. Nếu chưa, sau đó hãy yêu cầu trợ lý AI hủy hóa đơn và nhập lại với cùng ngày, cùng thuế GTGT, số hóa đơn của nhà cung cấp và tệp hóa đơn. Nếu Pacioli nêu chứng từ sau đó cần hủy trước, hãy làm theo các bước được nêu. Hãy làm việc này trước khi bán thêm hàng này. Hóa đơn sẽ có số mới trong Pacioli.',
    pl: 'Ten dokument ma datę 06.12.2026, wcześniejszą niż już zaksięgowana faktura PINV-1001 z 08.12.2026. Jeśli go zaksięgujesz, 40 000 đồng VAT z tej faktury zostanie na pozostałym towarze, a wartość zapasów będzie o tyle za wysoka. Konto 632 - Giá vốn hàng bán jest o 40 000 đồng za niskie. Możesz zaksięgować ten dokument. Czy poza tym dokumentem od zaksięgowania faktury sprzedano lub zużyto choć część towarów z tej faktury? Jeśli tak, przed jej anulowaniem zapytaj księgowego. Jeśli nie, poproś potem agenta AI, aby anulował fakturę i wprowadził ją ponownie z tą samą datą i tym samym VAT, numerem od dostawcy i plikiem. Jeśli Pacioli wskaże późniejszy dokument do wcześniejszego anulowania, wykonaj podane kroki. Zrób to, zanim sprzedasz więcej tego towaru. Faktura dostanie w Pacioli nowy numer.',
  },
};
const waits: BeforeItsBill = {
  ...dated,
  bill: 'PINV-1002',
  amount: null,
  accounts: [],
  again: undefined,
  waits: true,
  documents: ['1', '2', '3', '4', '5', '6', '7'].map((n) => ({
    schemaName: 'Shipment',
    name: `SHPM-100${n}`,
  })),
  words: {
    en: '7 documents of this batch are dated before bill PINV-1002 of 8 Dec 2026, which comes earlier in this batch. Have your agent request the batch again, with these documents before the bill. Otherwise part of the bill can stay in the wrong place.',
    vi: 'Lô này có 7 chứng từ có ngày trước ngày 08/12/2026 của hóa đơn PINV-1002, nhưng hóa đơn lại đứng trước trong lô. Hãy yêu cầu trợ lý AI gửi lại lô, xếp các chứng từ này trước hóa đơn. Nếu không, một phần của hóa đơn có thể nằm sai chỗ.',
    pl: 'Dokumenty z datą wcześniejszą niż faktura PINV-1002 z 08.12.2026, która jest w tym pakiecie przed nimi: 7. Poproś agenta AI o ponowne zgłoszenie pakietu z tymi dokumentami przed fakturą. W przeciwnym razie część faktury może zostać w niewłaściwym miejscu.',
  },
};
/** Issue 333. */
const passed: BeforeItsBill = {
  ...dated,
  date: '2026-12-10',
  billDate: '2026-12-05',
  amount: '12000',
  passed: true,
  words: {
    ...dated.words,
    en: `This document is dated 10 Dec 2026, before goods that had already gone out or come back when bill ${dated.bill} of 5 Dec 2026 was entered. If you post this document now, its cost lacks 12,000 đồng of the bill's VAT, and the stock is too high by that amount. Don't approve or post it yet. Apart from this document, have any goods on this bill been sold or used since it was posted? If so, ask your accountant before cancelling it. If not, have your agent cancel the bill, then ask for a new approval of this document and post it, and then enter the bill again with the same date and VAT, the supplier's bill number and the file. If Pacioli names another document to cancel first, follow its steps, and enter the bill last. The bill gets a new number in Pacioli.`,
  },
};
/** An account may have any name; a document's number is never this long. */
const long = dated.words.en.replace('632 - Giá vốn hàng bán', LONG_WORD);
const note = (bills: BeforeItsBill[], lang: 'en' | 'vi' = 'en') =>
  as({ ...SIGNED_IN.vnOwner, lang }, () => h(BeforeItsBillNotice, { bills }));

export default defineEntry({
  id: 'before-its-bill-notice',
  title: 'Dated before a bill that was entered earlier',
  group: 'Document',
  source: 'BeforeItsBillNotice.vue',
  about:
    'A stock draft dated before a supplier’s bill that is in the books already (issue 326): what of the bill stays in the wrong place, on which account, and what can be done. On its approval and its own page; in a batch once per bill, with the documents it is about. Display only: the person can still approve.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'One document',
      render: () => note([dated]),
    },
    {
      id: 'batch',
      kind: 'other',
      label: 'A batch: two bills, one still waiting in it',
      render: () =>
        note([{ ...dated, documents: waits.documents!.slice(0, 1) }, waits]),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      render: () => note([dated], 'vi'),
    },
    {
      id: 'passed',
      kind: 'other',
      label: 'Dated after the bill, before goods it counted (issue 333)',
      render: () => note([passed]),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Long names (wraps at 390)',
      render: () =>
        note([{ ...dated, words: { en: long, vi: long, pl: long } }]),
    },
  ],
  notApplicable: {
    focus: 'Its links take focus as every document link does.',
    disabled: 'Nothing to act on.',
    loading: 'Shown with the page’s data, never on its own.',
    error: 'It reads what the page already has; the page shows its errors.',
  },
});
