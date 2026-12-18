import { h } from 'vue';
import type { VNodeChild } from 'vue';
import LinkPicker from '../../src/components/LinkPicker.vue';
import type { RelatedRecord } from '../../src/lib/related';
import { LONG_WORD } from '../demo';
import { as, SIGNED_IN } from '../as';
import { VN_PARTIES } from '../sample/company';
import { defineEntry } from '../types';

const chip = (
  o: Partial<RelatedRecord> & Pick<RelatedRecord, 'name'>
): RelatedRecord => ({
  how: 'linked',
  schemaName: 'SalesInvoice',
  status: 'posted',
  date: '2026-10-14',
  party: VN_PARTIES.customer,
  total: '45754500',
  currency: 'VND',
  ...o,
});
const TWO = [
  chip({ name: 'SINV-1351' }),
  chip({
    schemaName: 'JournalEntry',
    name: 'JV-0402',
    party: null,
    remark: 'Trích trước chi phí điện tháng 9',
    total: '3850000',
  }),
];
type Props = InstanceType<typeof LinkPicker>['$props'];
const picker = (p: Props) => (): VNodeChild =>
  as({ ...SIGNED_IN.vnOwner }, () => h(LinkPicker, p));

export default defineEntry({
  id: 'link-picker',
  title: 'Link records picker (issue 231)',
  group: 'Document',
  source: 'LinkPicker.vue',
  about:
    'Choosing the records a journal entry links, on the form before Save and on a draft its drafter made: one type at a time, searching posted records by number, party or amount. Each chip’s remove button names its record; a refusal from the core is shown at its chip.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Two records chosen',
      render: picker({ modelValue: TWO }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the first chip’s remove button',
      focus: '[data-test=link-chip-remove]',
      render: picker({ modelValue: TWO }),
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'While saving',
      render: picker({ modelValue: TWO, disabled: true }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The core refused the second chip',
      render: picker({
        modelValue: TWO,
        refusal: { index: 1, text: 'Linked already.' },
      }),
    },
    {
      id: 'empty',
      kind: 'other',
      label: 'Nothing chosen yet',
      render: picker({ modelValue: [] }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A chip with a long party, one word longer than the line',
      render: picker({
        modelValue: [
          chip({
            name: 'SINV-1399',
            party: `Công ty Cổ phần Thương mại Dịch vụ Kỹ thuật Nông trại Đồi Thông Xanh (sample) ${LONG_WORD}`,
            total: '123456789012',
          }),
        ],
      }),
    },
  ],
  notApplicable: {
    loading:
      'The search says “Searching…” under its field; there is no loading state of the whole.',
  },
});
