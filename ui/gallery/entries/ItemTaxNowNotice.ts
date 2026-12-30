import { h } from 'vue';
import type { VNodeChild } from 'vue';
import ItemTaxNowNotice from '../../src/components/ItemTaxNowNotice.vue';
import type { ItemTaxNow } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

const lines = (item: string, tax: string, ...at: number[]) => ({
  lines: at.map((line) => ({ line, item, tax })),
  fact: {
    en: at
      .map((n) => `Line ${n}, ${item}: no tax, but the item has ${tax} now.`)
      .join(' '),
    vi: at
      .map(
        (n) =>
          `Dòng ${n}, ${item}: không có thuế, nhưng mặt hàng này hiện đã đặt ${tax}.`
      )
      .join(' '),
    pl: at
      .map(
        (n) =>
          `Wiersz ${n}, ${item}: bez podatku, ale ta pozycja ma teraz ${tax}.`
      )
      .join(' '),
  },
  message: '',
});
const SALE: ItemTaxNow = {
  ...lines('Service', 'VAT-10-OUT', 1),
  question: {
    en: 'Was the tax forgotten here? Then don’t approve this: ask your agent to add it. The customer pays it on top. If no tax is due on this sale, it is right as it is.',
    vi: 'Có phải đã quên thuế ở đây không? Nếu vậy, đừng duyệt: hãy bảo agent của bạn thêm vào. Khách sẽ trả thêm phần thuế đó. Nếu lần bán này không phải tính thuế thì giữ nguyên là đúng.',
    pl: 'Czy podatek został tu pominięty? Wtedy nie zatwierdzaj: poproś agenta, żeby go dodał. Klient zapłaci go dodatkowo. Jeśli od tej sprzedaży podatek się nie należy, tak jest poprawnie.',
  },
};
const BILL: ItemTaxNow = {
  lines: [1, 3].map((line) => ({
    ...{ line, item: 'Printer paper', tax: 'VAT-10-OUT' },
  })),
  message: '',
  fact: {
    en: 'Line 1, Printer paper: no tax on this bill; the item’s tax setting is VAT-10-OUT now. Line 3, Printer paper: no tax on this bill; the item’s tax setting is VAT-10-OUT now. That setting doesn’t tell whether the supplier charged tax.',
    vi: 'Dòng 1, Printer paper: không có thuế trên hóa đơn mua này; thuế hiện đặt cho mặt hàng là VAT-10-OUT. Dòng 3, Printer paper: không có thuế trên hóa đơn mua này; thuế hiện đặt cho mặt hàng là VAT-10-OUT. Thiết lập đó không cho biết nhà cung cấp có tính thuế hay không.',
    pl: 'Wiersz 1, Printer paper: bez podatku na tej fakturze zakupu; podatek ustawiony teraz dla tej pozycji to VAT-10-OUT. Wiersz 3, Printer paper: bez podatku na tej fakturze zakupu; podatek ustawiony teraz dla tej pozycji to VAT-10-OUT. To ustawienie nie mówi, czy dostawca naliczył podatek.',
  },
  question: {
    en: 'Look at the supplier’s invoice. Does it show tax on these lines? Then don’t approve this: ask your agent to enter it as the invoice shows it. If it shows none, it is right as it is.',
    vi: 'Hãy xem hóa đơn của nhà cung cấp. Những dòng này trên hóa đơn có thuế không? Nếu có, đừng duyệt: hãy bảo agent của bạn nhập đúng như trên hóa đơn. Nếu không có, giữ nguyên là đúng.',
    pl: 'Sprawdź fakturę dostawcy. Czy jest na niej podatek w tych wierszach? Wtedy nie zatwierdzaj: poproś agenta, żeby wpisał go tak, jak na fakturze. Jeśli go nie ma, tak jest poprawnie.',
  },
};
const TILL: ItemTaxNow = {
  ...lines('Service', 'VAT-10-OUT', 1),
  question: {
    en: 'This was sold and paid at the till, so no tax can be added to it now. Declining it doesn’t change that. If tax was due on it, ask your accountant what to do. The next sale has the item’s tax.',
    vi: 'Đơn này đã bán và thu tiền tại quầy, nên giờ không thể thêm thuế nữa. Từ chối duyệt cũng không thay đổi được điều đó. Nếu lần bán này phải tính thuế, hãy hỏi kế toán cần làm gì. Lần bán sau sẽ có thuế của mặt hàng.',
    pl: 'To sprzedano i opłacono przy kasie, więc podatku nie można już dodać. Odmowa tego nie zmieni. Jeśli od tej sprzedaży należał się podatek, zapytaj księgowego, co zrobić. Następna sprzedaż będzie miała podatek tej pozycji.',
  },
};
const shown = (notes: ItemTaxNow[], lang?: 'vi' | 'pl') => (): VNodeChild =>
  as({ ...SIGNED_IN.vnOwner, lang }, () => h(ItemTaxNowNotice, { notes }));

export default defineEntry({
  id: 'item-tax-now-notice',
  title: 'Approvals: no tax on a line whose item has one now',
  group: 'Document',
  source: 'ItemTaxNowNotice.vue',
  about:
    'A saved draft keeps a line without tax, also when its item gets a default tax afterwards. The tax may have been forgotten, so the draft, its approval and the batch name the line and ask. Display only: the person can still approve.',
  states: [
    { id: 'default', kind: 'default', label: 'A sale', render: shown([SALE]) },
    { id: 'bill', kind: 'other', label: 'A bill', render: shown([BILL]) },
    {
      id: 'batch',
      kind: 'other',
      label: 'In a batch, with links',
      render: shown([
        { ...SALE, schemaName: 'SalesInvoice', name: 'SINV-1021' },
        { ...BILL, schemaName: 'PurchaseInvoice', name: 'PINV-1008' },
      ]),
    },
    {
      id: 'till',
      kind: 'other',
      label: 'A sale paid at the till, at the closing',
      render: shown([
        { ...TILL, schemaName: 'SalesInvoice', name: 'SINV-1030' },
      ]),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long word in an item’s name',
      render: shown([{ ...SALE, ...lines(LONG_WORD, 'VAT-10-OUT', 1) }]),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'Vietnamese',
      render: shown([SALE], 'vi'),
    },
    { id: 'pl', kind: 'other', label: 'Polish', render: shown([BILL], 'pl') },
  ],
  notApplicable: {
    focus: 'Its links are the shared ones.',
    disabled: 'Nothing here is ever switched off.',
    loading: 'It comes with the page it is on.',
    error: 'It is a question; nothing is refused.',
  },
});
