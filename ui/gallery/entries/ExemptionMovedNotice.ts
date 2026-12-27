import { h } from 'vue';
import type { VNodeChild } from 'vue';
import ExemptionMovedNotice from '../../src/components/ExemptionMovedNotice.vue';
import type { ExemptionMoved } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

/** As agent-tools/exemptionMoved.ts words them (made-up customer). */
const REMOVED: ExemptionMoved = {
  kind: 'removed',
  needsPerson: true,
  words: {
    en: 'This sale counts as exempt from sales tax (Resale certificate 12-3456, Florida). On 12 December 2026, Example Buyer’s mark as exempt was taken away. Was the customer still exempt on 3 December 2026, the day of the sale? Look at the customer’s certificate. If so, you can approve the sale as it is. If not, reject it, and tell your agent which tax to charge. If tax is due and isn’t charged, your company may have to pay it itself.',
    vi: 'Đơn bán này được tính là miễn thuế bán hàng (Resale certificate 12-3456, Florida). Ngày 12/12/2026, dấu miễn thuế của Example Buyer đã bị bỏ. Vào ngày bán 3/12/2026, khách hàng còn được miễn thuế không? Hãy xem giấy chứng nhận của khách. Nếu còn, bạn có thể duyệt như hiện tại. Nếu không, hãy từ chối và cho agent biết cần tính thuế nào. Nếu phải thu thuế mà không thu, công ty có thể phải tự nộp.',
    pl: 'Ta sprzedaż liczy się jako zwolniona z podatku od sprzedaży (Resale certificate 12-3456, Florida). Dnia 12.12.2026 usunięto oznaczenie zwolnienia klienta Example Buyer. Czy klient był jeszcze zwolniony 03.12.2026, w dniu sprzedaży? Sprawdź jego zaświadczenie. Jeśli tak, możesz zatwierdzić sprzedaż bez zmian. Jeśli nie, odrzuć ją i powiedz agentowi, jaki podatek naliczyć. Jeśli podatek się należy, a nie zostanie naliczony, firma może musieć zapłacić go sama.',
  },
};
const plain = (
  kind: ExemptionMoved['kind'],
  en: string,
  needsPerson?: true
): ExemptionMoved => ({ kind, needsPerson, words: { en, vi: en, pl: en } });
const changed = (now: string) =>
  plain(
    'changed',
    `This sale has another exemption certificate than Example Buyer has now. On the sale: EX-1. Now, since 12 December 2026: ${now}. Which one held on 3 December 2026, the day of the sale? If it is the one on the sale, you can approve it. If it is the new one, reject the sale and have your agent take it over. If neither held, reject it, and tell your agent which tax to charge.`,
    true
  );
const TAXED = plain(
  'nowExemptTaxed',
  'Example Buyer has been marked as exempt from sales tax since 12 December 2026, and this sale charges Florida sales tax 6%. If the exemption covers this sale, reject it and have your agent take the tax off. If not, you can approve it.'
);
const UNTAXED = plain(
  'nowExempt',
  'Example Buyer has been marked as exempt from sales tax since 12 December 2026. This sale has no tax, but the sales tax report lists it as not taxed, not as exempt. If the exemption covers it, have your agent take over the mark before you approve it.'
);
const shown = (notes: ExemptionMoved[], lang?: 'vi') => (): VNodeChild =>
  as({ ...SIGNED_IN.vnOwner, lang }, () => h(ExemptionMovedNotice, { notes }));

export default defineEntry({
  id: 'exemption-moved-notice',
  title: 'Approvals: the customer’s sales tax exemption is another one now',
  group: 'Document',
  source: 'ExemptionMovedNotice.vue',
  about:
    'United States (issue 407): a draft sale keeps the customer’s exemption from sales tax as it was when the sale was made. When the customer’s is another one now, the approval’s page says what differs and what to look at, above the document. In a batch each such sale is named, and what to do comes first.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Taken away since: only a person can approve',
      render: shown([REMOVED]),
    },
    {
      id: 'changed',
      kind: 'other',
      label: 'Another certificate',
      render: shown([changed('EX-2')]),
    },
    {
      id: 'taxed',
      kind: 'other',
      label: 'Exempt now, and the sale charges tax',
      render: shown([TAXED]),
    },
    {
      id: 'untaxed',
      kind: 'other',
      label: 'Exempt now, and the sale has no tax',
      render: shown([UNTAXED]),
    },
    {
      id: 'batch',
      kind: 'other',
      label: 'A batch: two of its sales',
      render: shown([
        { ...REMOVED, schemaName: 'SalesInvoice', name: 'SINV-1021' },
        { ...TAXED, schemaName: 'SalesInvoice', name: 'SINV-1024' },
      ]),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A certificate with one unbroken word',
      render: shown([changed(LONG_WORD)]),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      alone: true,
      render: shown([REMOVED], 'vi'),
    },
  ],
  notApplicable: {
    focus: 'Words and links only: the decision is the page’s.',
    disabled: 'Words only.',
    loading: 'Shown with the approval or batch, never on its own.',
    error: 'It is itself the notice; the page shows its own errors.',
  },
});
