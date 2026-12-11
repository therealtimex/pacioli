import { h } from 'vue';
import ClosingReason from '../../src/components/ClosingReason.vue';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

const Y = { fromDate: '2026-01-01', toDate: '2026-12-31' };
const SINCE =
  'since it was drafted, entries in the year 2026-01-01 – 2026-12-31 were posted or cancelled, and 5113 Doanh thu cung cấp dịch vụ for the year now comes to 1,050,000, but the entry moves 1,000,000 from it';
const reason = (facts?: unknown) => () =>
  h(ClosingReason, {
    stale: { code: 'CLOSING_ENTRY_STALE', since: SINCE, facts } as never,
  });
const account = (i: number, now: string, moved = '0') => ({
  number: `51${i}`,
  name: `Doanh thu mẫu ${i}`,
  now,
  moved,
  kind: 'income',
});

export default defineEntry({
  id: 'closing-reason',
  title: 'Approvals: why a year-end close is out of date',
  group: 'Document',
  source: 'ClosingReason.vue',
  about:
    'Inside the approval’s “This close is out of date.” and each batch item (ui r166, r168): the server’s English clause, or for a Vietnamese close in vi or pl the reason worded from core2 r167’s facts; several accounts as a list of five at most, then how many more.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'English, or a close without facts: the server’s clause',
      render: reason(),
    },
    {
      id: 'vi-one-account',
      kind: 'other',
      label: 'vi: one account, the entry moves another amount',
      render: () =>
        as(
          { ...SIGNED_IN.owner, lang: 'vi' },
          reason({
            entry: 'income',
            ...Y,
            accounts: [
              {
                number: '5113',
                name: 'Doanh thu cung cấp dịch vụ',
                now: '1050000',
                moved: '1000000',
              },
            ],
          })
        ),
    },
    {
      id: 'pl-result-loss',
      kind: 'other',
      label: 'pl: the result entry, now a loss',
      render: () =>
        as(
          { ...SIGNED_IN.owner, lang: 'pl' },
          reason({
            entry: 'result',
            ...Y,
            result: {
              now: '-100000',
              moved: '755000',
              from: { number: '911', name: 'Xác định kết quả kinh doanh' },
              to: {
                number: '4212',
                name: 'Lợi nhuận sau thuế chưa phân phối năm nay',
              },
            },
          })
        ),
    },
    {
      id: 'long',
      kind: 'long',
      label:
        'vi: seven accounts, one on its unusual side: five lines, then “and 2 more”',
      render: () =>
        as(
          { ...SIGNED_IN.owner, lang: 'vi' },
          reason({
            entry: 'both',
            ...Y,
            accounts: [1, 2, 3, 4, 5, 6, 7].map((i) =>
              account(i, i === 2 ? '-5000' : `${i}0000`)
            ),
          })
        ),
    },
  ],
  notApplicable: {
    focus: 'Text and a list: nothing in it takes focus.',
    disabled: 'Nothing to act on.',
    loading: 'Shown with the approval, never on its own.',
    error: 'It reads what the page already has; the page shows its errors.',
  },
});
