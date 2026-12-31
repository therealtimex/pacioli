import { h } from 'vue';
import FuelNotice from '../../src/components/FuelNotice.vue';
import type { VatNotDeclared } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

/** Issue 462: agent-tools/fuelVat.ts vatNotDeclaredNote. Made-up documents. */
const ABOUT_FUEL = {
  en: 'Pacioli can’t tell: is any of this petrol, diesel, kerosene, fuel oil or aviation fuel? Check when the buyer took ownership or got the right to use it, usually at handover; at a fuel station, the end of each sale. Through 31/12/2026 the usual treatment is “not declared” (19/2026/QH16, 43/2026/NQ-CP). After that day it is normally 10%, unless a new resolution says otherwise. If transfer and invoicing fall on opposite sides of that day, ask your accountant first.',
  vi: 'Pacioli không biết được: ở đây có xăng, dầu diesel, dầu hỏa, dầu mazut hoặc nhiên liệu bay không? Hãy kiểm tra khi nào bên mua nhận quyền sở hữu hoặc quyền sử dụng, thường là lúc giao hàng; ở cửa hàng bán lẻ xăng dầu là khi kết thúc từng lần bán. Đến hết ngày 31/12/2026, thông thường là “không phải kê khai, tính nộp” (19/2026/QH16, 43/2026/NQ-CP). Sau ngày đó thông thường là 10%, trừ khi có nghị quyết mới. Nếu ngày chuyển giao và ngày lập hóa đơn nằm ở hai phía của ngày này, hãy hỏi kế toán trước.',
  pl: 'Pacioli tego nie wie: czy jest tu benzyna, olej napędowy, nafta, olej opałowy lub paliwo lotnicze? Sprawdź, kiedy nabywca uzyskał własność lub prawo do korzystania z niego, zwykle przy wydaniu; na stacji paliw liczy się koniec każdej sprzedaży. Do 31/12/2026 zwykle nie deklaruje się VAT (19/2026/QH16, 43/2026/NQ-CP). Po tym dniu stawka to zwykle 10%, chyba że nowa uchwała stanowi inaczej. Jeśli przekazanie i faktura wypadają po dwóch stronach tego dnia, najpierw zapytaj księgowego.',
};
const FUEL: VatNotDeclared = {
  about: ABOUT_FUEL,
  lines: [
    {
      line: 1,
      of: 'invoice',
      words: {
        en: 'Line 1, Dầu diesel: this line has no VAT (VAT-KKKNT-OUT), as in order SO-1007. This sale is dated 05/01/2027, and no shipment in the books shows when the goods were delivered. If it is fuel delivered after 31/12/2026, don’t approve it: ask your agent to give this line 10%. The customer then pays the VAT on top. If it was delivered by then, or isn’t fuel, it can be right that this line has no VAT.',
        vi: 'Dòng 1, Dầu diesel: dòng này không có thuế GTGT (VAT-KKKNT-OUT), theo đơn hàng SO-1007. Hóa đơn bán này ghi ngày 05/01/2027, và không có phiếu giao hàng nào trên sổ cho biết hàng được giao ngày nào. Nếu là xăng dầu giao sau ngày 31/12/2026, đừng duyệt: hãy bảo agent của bạn đặt thuế 10% cho dòng này. Khi đó khách trả thêm phần thuế GTGT. Nếu đã giao chậm nhất ngày đó, hoặc không phải xăng dầu, thì không có thuế GTGT có thể là đúng.',
        pl: 'Wiersz 1, Dầu diesel: ten wiersz nie ma VAT (VAT-KKKNT-OUT), tak jak zamówienie SO-1007. Ta sprzedaż ma datę 05/01/2027, a żadne wydanie w księgach nie pokazuje, kiedy towar dostarczono. Jeśli to paliwo dostarczone po 31/12/2026, nie zatwierdzaj: poproś agenta, żeby dał temu wierszowi 10%. Klient zapłaci wtedy VAT dodatkowo. Jeśli dostarczono je najpóźniej tego dnia albo to nie paliwo, brak VAT może być poprawny.',
      },
    },
  ],
};
const DELIVERED: VatNotDeclared = {
  about: ABOUT_FUEL,
  lines: [
    {
      line: 1,
      of: 'shipment',
      words: {
        en: 'Line 1, Dầu diesel: this line has VAT (VAT-10-OUT), and this item had none declared before. The goods left on 30/12/2026 (posted shipment). If it is fuel, don’t approve it yet: the customer may pay VAT that isn’t due. Ask your accountant first. If they agree, have your agent give this line VAT-KKKNT-OUT. If it isn’t fuel, leave it as it is. An invoice made after the delivery can be fined as late.',
        vi: 'Dòng 1, Dầu diesel: dòng này có thuế GTGT (VAT-10-OUT), trong khi trước đây mặt hàng này không phải kê khai thuế GTGT. Hàng đã xuất ngày 30/12/2026 (theo phiếu giao hàng đã ghi sổ). Nếu là xăng dầu, đừng duyệt vội: khách có thể phải trả khoản thuế GTGT không phải nộp. Hãy hỏi kế toán trước. Nếu kế toán đồng ý, hãy bảo agent của bạn đặt VAT-KKKNT-OUT cho dòng này. Nếu không phải xăng dầu, hãy giữ nguyên. Hóa đơn lập sau khi giao hàng có thể bị phạt vì lập muộn.',
        pl: 'Wiersz 1, Dầu diesel: ten wiersz ma VAT (VAT-10-OUT), a wcześniej od tej pozycji nie deklarowano VAT. Towar wydano 30/12/2026 (zaksięgowane wydanie). Jeśli to paliwo, jeszcze nie zatwierdzaj: klient może zapłacić nienależny VAT. Najpierw zapytaj księgowego. Jeśli się zgodzi, poproś agenta, żeby dał temu wierszowi VAT-KKKNT-OUT. Jeśli to nie paliwo, zostaw bez zmian. Za fakturę wystawioną po dostawie może grozić kara.',
      },
    },
  ],
};
const show =
  (notes: (VatNotDeclared & { name?: string })[], lang?: 'vi' | 'pl') => () =>
    as({ ...SIGNED_IN.vnOwner, lang }, () => h(FuelNotice, { notes }));

export default defineEntry({
  id: 'fuel-notice',
  title: 'Approval: is it fuel?',
  group: 'Document',
  source: 'FuelNotice.vue',
  about:
    'On an approval, single or batch, and on the draft of a Vietnamese sale from 1 January 2027 (issue 462): fuel had no VAT declared up to 31 December 2026, by the day of delivery, and Pacioli can’t tell which goods are fuel. The question and the rule once, then a sentence for each line whose tax may not fit its day. It is for the reader only: the person can still approve.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'No VAT, from an older order',
      render: show([FUEL]),
    },
    {
      id: 'delivered',
      kind: 'other',
      label: 'With VAT, delivered in December',
      render: show([DELIVERED]),
    },
    {
      id: 'batch',
      kind: 'long',
      label: 'In a batch: two sales',
      render: show([
        { ...FUEL, name: 'SINV-1042' },
        { ...DELIVERED, name: 'SINV-1043' },
      ]),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'Vietnamese',
      render: show([FUEL], 'vi'),
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'Polish',
      render: show([DELIVERED], 'pl'),
    },
  ],
  notApplicable: {
    focus: 'Its title takes the focus only from the reminder’s jump.',
    disabled: 'Nothing in it can be used.',
    loading: 'It comes with the approval, never on its own.',
    error: 'It comes with the approval, never on its own.',
  },
});
