import { h } from 'vue';
import NeedsYou from '../../../src/components/ui/NeedsYou.vue';
import type { NeedsYouItem } from '../../../src/components/ui/NeedsYou.vue';
import { amt } from '../../../src/lib/format';
import { as, SIGNED_IN } from '../../as';
import { VN_PARTIES } from '../../sample/company';
import { VN_NEEDS } from '../../sample/home';
import { defineEntry } from '../../types';

const FOUR: NeedsYouItem[] = [
  {
    key: 'approval',
    icon: 'seal-check',
    title: '1 approval waiting',
    figure: amt(VN_NEEDS.approval.amount, 'VND'),
    unit: 'VND',
    detail: `Payment made to ${VN_PARTIES.supplier}, asked today at 18:32.`,
    action: 'Review it',
    to: '/approvals',
  },
  {
    key: 'close',
    icon: 'calendar-check',
    title: 'Close November',
    figure: '6',
    unit: 'open items',
    detail: '4 drafts aren’t posted and 2 bank lines aren’t matched.',
    action: 'Open month end',
    to: '/month-end',
    tone: 'attention',
  },
  {
    key: 'filing',
    icon: 'file-text',
    title: 'VAT return 01/GTGT, November 2026',
    figure: '2026-12-20',
    unit: 'due',
    detail:
      'In 8 days. Monthly: your agent prepares it once November is closed.',
    action: 'Open tax reports',
    to: '/reports',
    tone: 'attention',
  },
  {
    key: 'overdue',
    icon: 'clock',
    title: '12 customers overdue',
    figure: amt(VN_NEEDS.overdue.total, 'VND'),
    unit: 'VND',
    detail: 'Oldest: SINV-1046, 340 days.',
    action: 'See who owes',
    to: '/overdue',
  },
];

const strip = (items: NeedsYouItem[], lang: 'en' | 'vi' = 'en') =>
  as({ ...SIGNED_IN.vnOwner, lang }, () => h(NeedsYou, { items }));

export default defineEntry({
  id: 'needs-you',
  title: 'Needs you',
  group: 'Base components',
  source: 'ui/NeedsYou.vue',
  about:
    'Home’s first part (G3 S8, D2): the heading “Needs you”, then up to four NeedsYouCards, most urgent first (the page orders them; a fifth is left out): two a row from 640 px of content (2×2 at 1280), one a row on a phone. With nothing to show, one plain line and no empty grid.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Four things wait (the Vietnamese sample): 2×2, most urgent first',
      render: () => strip(FOUR),
    },
    {
      id: 'none',
      kind: 'other',
      label: 'Nothing needs you: one line, no grid',
      render: () => strip([]),
    },
    {
      id: 'two',
      kind: 'other',
      label: 'Two things wait',
      render: () => strip([FOUR[0], FOUR[3]]),
    },
    {
      id: 'more',
      kind: 'other',
      label: 'Five given: the first four show',
      render: () =>
        strip(
          FOUR.concat({
            key: 'fifth',
            icon: 'bank',
            title: '3 bank lines without a match',
            detail: 'From the November statement.',
            action: 'Match them',
            to: '/bank',
          })
        ),
    },
    {
      id: 'incomplete',
      kind: 'other',
      label:
        'A read failed (task hm6): its card is left out, one line says so with Try again, never “Nothing needs you”',
      render: () =>
        as(SIGNED_IN.vnOwner, () =>
          h(NeedsYou, { items: [FOUR[0]], incomplete: true }, () =>
            h('p', { class: 'flex flex-wrap items-center gap-2' }, [
              h(
                'span',
                'Pacioli couldn’t check month end and overdue invoices.'
              ),
              h(
                'button',
                {
                  type: 'button',
                  class: 'ui-btn',
                  'data-variant': 'outline',
                  'data-size': 'sm',
                },
                'Try again'
              ),
            ])
          )
        ),
    },
    {
      id: 'incomplete-none',
      kind: 'other',
      label:
        'Nothing else to show and a read failed: no “Nothing needs you” line',
      render: () =>
        as(SIGNED_IN.vnOwner, () =>
          h(NeedsYou, { items: [], incomplete: true }, () =>
            h('p', 'Pacioli couldn’t check overdue invoices.')
          )
        ),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the first card’s action',
      focus: '[data-test=needs-you-action]',
      render: () => strip(FOUR),
    },
    {
      id: 'long',
      kind: 'long',
      label:
        'In Vietnamese: the heading and long cards; and the none line in Vietnamese',
      render: () =>
        as({ ...SIGNED_IN.vnOwner, lang: 'vi' }, () =>
          h('div', { class: 'space-y-6' }, [
            h(NeedsYou, {
              items: [
                {
                  key: 'approval',
                  icon: 'seal-check',
                  title: '1 yêu cầu chờ bạn phê duyệt',
                  figure: amt(VN_NEEDS.approval.amount, 'VND'),
                  unit: 'VND',
                  detail:
                    'Phiếu chi cho Công ty Cổ phần Thương mại Dịch vụ Kỹ thuật Nông trại Đồi Thông Xanh (sample), gửi hôm nay lúc 18:32.',
                  action: 'Xem và phê duyệt',
                  to: '/approvals',
                },
                {
                  key: 'close',
                  icon: 'calendar-check',
                  title: 'Khoá sổ tháng 11',
                  figure: '6',
                  unit: 'việc còn mở',
                  detail:
                    '4 chứng từ nháp chưa ghi sổ và 2 dòng sao kê ngân hàng chưa đối chiếu.',
                  action: 'Mở khoá sổ cuối tháng',
                  to: '/month-end',
                  tone: 'attention',
                },
              ],
              headingId: 'needs-you-vi',
            }),
            h(NeedsYou, { items: [], headingId: 'needs-you-vi-none' }),
          ])
        ),
    },
  ],
  notApplicable: {
    disabled: 'nothing to turn off: what the owner can’t act on isn’t shown',
    loading:
      'the page shows the heading and a StateBlock loading in its place (Home Screen, loading)',
    error:
      'the page shows the heading and a StateBlock that failed, with Try again (Home Screen, error)',
  },
});
