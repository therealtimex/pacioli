import { h } from 'vue';
import OpeningBesideNotice from '../../src/components/OpeningBesideNotice.vue';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

const OTHER = { name: 'JV-1001', date: '2027-01-01', submitted: true };
const BESIDE = {
  others: [OTHER],
  both: [
    {
      account: '1561 - Giá mua hàng hóa',
      party: null,
      here: '70000000.00',
      there: '70000000.00',
      entry: 'JV-1001',
    },
    {
      account: '331 - Phải trả cho người bán',
      party: 'Công ty An Phát',
      here: '-60000000.00',
      there: '-45000000.00',
      entry: 'JV-1001',
    },
  ],
  stock: { why: 'openings' as const, entries: ['JV-1001'] },
};
const note = (extra: Record<string, unknown> = {}, reader = false) =>
  h(OpeningBesideNotice, {
    beside: { ...BESIDE, ...extra },
    currency: 'VND',
    reader,
  });

export default defineEntry({
  id: 'opening-beside-notice',
  title: 'An opening entry beside another one',
  group: 'Document',
  source: 'OpeningBesideNotice.vue',
  about:
    'An approval of an opening entry while another one exists (issue 116): which one, each account and party in both with both amounts, and stock that may be counted twice. Approve stays.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'The same accounts in both',
      render: () => note(),
    },
    {
      id: 'none',
      kind: 'default',
      label: 'Nothing in both',
      render: () => note({ both: [], stock: null }),
    },
    {
      id: 'received',
      kind: 'default',
      label: 'One opening, its stock received by item too',
      render: () =>
        note({
          others: [],
          both: [],
          stock: {
            why: 'receipts',
            here: true,
            value: '70000000.00',
            receipts: ['SMOV-1001'],
          },
        }),
    },
    {
      id: 'elsewhere',
      kind: 'default',
      label: 'Stock counted twice in another entry: a note',
      render: () =>
        note({
          both: [],
          stock: {
            why: 'receipts',
            here: false,
            value: '70000000.00',
            receipts: ['SMOV-1001'],
          },
        }),
    },
    {
      id: 'many',
      kind: 'long',
      label: 'The same opening entered twice: five, then all',
      render: () =>
        note({
          both: Array.from({ length: 60 }, (_, n) => ({
            ...BESIDE.both[1],
            party: `Khách hàng mẫu ${n + 1}`,
          })),
        }),
    },
    {
      id: 'reader',
      kind: 'default',
      label: 'Someone who only reads',
      render: () => note({}, true),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long account and party',
      render: () =>
        note({
          both: [
            {
              ...BESIDE.both[1],
              account: `331 - ${LONG_WORD}`,
              party: LONG_WORD,
            },
          ],
        }),
    },
  ],
  notApplicable: {
    focus: 'its links and Show all are the shared ones',
    disabled: 'it only reads; nothing to switch off',
    loading: 'it comes with the approval, read once',
    error:
      'it has no error of its own: an approval without openingBeside shows no notice',
  },
});
