import { h } from 'vue';
import VatCutNotice from '../../src/components/VatCutNotice.vue';
import type { VatCutNote } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

/** Issue 258: agent-tools/vatCut.ts vatCutNote. Made-up documents. */
const LINE = {
  line: 1,
  item: 'Bàn gỗ',
  day: '2027-01-05',
  of: 'invoice' as const,
  ended: true,
  words: {
    en: 'Line 1, Bàn gỗ: this sale charges 8% VAT, but that rate ended on 31/12/2026 (174/2025/NĐ-CP) and the day that counts is 05/01/2027. The usual rate is 10% (VAT-10-OUT). If 8% is wrong, the company owes the difference: don’t approve it, and ask your agent to correct it.',
    vi: 'Dòng 1, Bàn gỗ: hóa đơn bán này tính thuế GTGT 8%, nhưng thuế suất đó đã hết hiệu lực sau ngày 31/12/2026 (174/2025/NĐ-CP), còn ngày tính thuế là 05/01/2027. Thuế suất thông thường là 10% (VAT-10-OUT). Nếu 8% là sai, công ty phải nộp phần chênh lệch: đừng duyệt, và hãy bảo trợ lý sửa lại.',
    pl: 'Wiersz 1, Bàn gỗ: ta sprzedaż ma VAT 8%, ale ta stawka skończyła się 31/12/2026 (174/2025/NĐ-CP), a liczy się dzień 05/01/2027. Zwykła stawka to 10% (VAT-10-OUT). Jeśli 8% jest błędne, firma dopłaca różnicę: nie zatwierdzaj i poproś agenta o poprawkę.',
  },
};
const NOTE: VatCutNote = {
  side: 'sales',
  ended: true,
  lines: [LINE],
};
const KEPT_WORDS = {
  en: 'Line 1, Bàn gỗ: 8% is kept, because whoever drafted this says the goods or service were delivered on 29/12/2026. No shipment in the books shows it: check that date before you approve, and keep the delivery note or acceptance record. The day money was received doesn’t count. If this is a service billed after monthly reconciliation, ask your accountant: 10% may apply. An invoice issued after delivery can be fined as late. This reading isn’t checked by an accountant yet.',
  vi: 'Dòng 1, Bàn gỗ: giữ 8% vì người lập hóa đơn khai rằng đã giao hàng hoặc hoàn thành dịch vụ ngày 29/12/2026.',
  pl: 'Wiersz 1, Bàn gỗ: zostaje 8%, bo osoba, która to przygotowała, podaje, że towar lub usługę dostarczono 29/12/2026.',
};
const KEPT: VatCutNote = {
  ...NOTE,
  ended: false,
  lines: [
    {
      ...LINE,
      day: '2026-12-29',
      of: 'stated',
      ended: false,
      words: KEPT_WORDS,
    },
  ],
};
const show = (cut: VatCutNote, name?: string, lang?: 'vi' | 'pl') => () =>
  as({ ...SIGNED_IN.vnOwner, lang }, () => h(VatCutNotice, { cut, name }));

export default defineEntry({
  id: 'vat-cut-notice',
  title: 'Approval: 8% VAT after it ended',
  group: 'Document',
  source: 'VatCutNotice.vue',
  about:
    'On an approval, single or batch, of a Vietnamese invoice dated after the 8% VAT rate ended (issue 258): a sentence for each line at 8%, with the day that decides and who gave it. It is for the reader only: the person can still approve.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A sale still at 8%',
      render: show(NOTE),
    },
    {
      id: 'kept',
      kind: 'other',
      label: '8% kept: a delivery day stated by the drafter',
      render: show(KEPT),
    },
    {
      id: 'batch',
      kind: 'other',
      label: 'In a batch: which document',
      render: show(NOTE, 'SINV-1042'),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'Vietnamese',
      render: show(NOTE, undefined, 'vi'),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Three lines',
      render: show({
        ...NOTE,
        lines: [1, 2, 3].map((line) => ({ ...LINE, line })),
      }),
    },
  ],
  notApplicable: {
    focus: 'Nothing in it takes the focus.',
    disabled: 'Nothing in it can be used.',
    loading: 'It comes with the approval, never on its own.',
    error: 'It comes with the approval, never on its own.',
  },
});
