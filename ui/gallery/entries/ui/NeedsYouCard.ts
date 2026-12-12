import { h } from 'vue';
import NeedsYouCard from '../../../src/components/ui/NeedsYouCard.vue';
import { amt } from '../../../src/lib/format';
import { as, SIGNED_IN } from '../../as';
import { VN_PARTIES } from '../../sample/company';
import { VN_NEEDS } from '../../sample/home';
import { defineEntry } from '../../types';

/** As NeedsYou lays them out: a card is as wide as its column. */
const column = (cards: unknown[]) =>
  h('div', { class: 'grid gap-3 max-w-xl' }, cards as never);

const vn = (render: () => unknown) =>
  as(SIGNED_IN.vnOwner, () => column([render()]));

const approval = () =>
  h(NeedsYouCard, {
    icon: 'seal-check',
    title: '1 approval waiting',
    figure: amt(VN_NEEDS.approval.amount, 'VND'),
    unit: 'VND',
    detail: `Payment made to ${VN_PARTIES.supplier}, asked today at 18:32.`,
    action: 'Review it',
    to: '/approvals',
  });

const close = () =>
  h(NeedsYouCard, {
    icon: 'calendar-check',
    title: 'Close November',
    figure: '6',
    unit: 'open items',
    detail: '4 drafts aren’t posted and 2 bank lines aren’t matched.',
    action: 'Open month end',
    to: '/month-end',
    tone: 'attention',
  });

const filing = () =>
  h(NeedsYouCard, {
    icon: 'file-text',
    title: 'VAT return 01/GTGT, November 2026',
    figure: '2026-12-20',
    unit: 'due',
    detail:
      'In 8 days. Monthly: your agent prepares it once November is closed.',
    action: 'Open tax reports',
    to: '/reports',
    tone: 'attention',
  });

const overdue = () =>
  h(NeedsYouCard, {
    icon: 'clock',
    title: '12 customers overdue',
    figure: amt(VN_NEEDS.overdue.total, 'VND'),
    unit: 'VND',
    detail: 'Oldest: SINV-1046, 340 days.',
    action: 'See who owes',
    to: '/overdue',
  });

export default defineEntry({
  id: 'needs-you-card',
  title: 'Needs you card',
  group: 'Base components',
  source: 'ui/NeedsYouCard.vue',
  about:
    'One thing that needs the owner, on Home (G3 S8, D2): an icon, a short title, one figure or date in the figure size, one line of detail and one action, the card’s only link (its name adds the title). `tone="attention"` marks a date passed or near with a warn edge; the words say it too. NeedsYou lays out up to four.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'An approval waiting (the Vietnamese sample, VND)',
      render: () => vn(approval),
    },
    {
      id: 'kinds',
      kind: 'other',
      label:
        'Each kind: approvals waiting, closing a month, the next filing, who is overdue',
      render: () =>
        as(SIGNED_IN.vnOwner, () =>
          column([approval(), close(), filing(), overdue()])
        ),
    },
    {
      id: 'attention',
      kind: 'other',
      label:
        'Attention: a date near (warn edge and icon; “In 8 days” says it in words)',
      render: () => vn(filing),
    },
    {
      id: 'no-figure',
      kind: 'other',
      label: 'No figure: a first step (a company made today)',
      render: () =>
        as(SIGNED_IN.owner, () =>
          column([
            h(NeedsYouCard, {
              icon: 'robot',
              title: 'Connect your agent',
              detail:
                'It records sales, bills and bank lines. Nothing is posted until you approve it.',
              action: 'Connect it',
              to: '/settings',
            }),
          ])
        ),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the action',
      focus: '[data-test=needs-you-action]',
      render: () => vn(approval),
    },
    {
      id: 'long',
      kind: 'long',
      label:
        'In Vietnamese: a long title, a long figure, and a detail with one unbroken word',
      render: () =>
        as({ ...SIGNED_IN.vnOwner, lang: 'vi' }, () =>
          column([
            h(NeedsYouCard, {
              icon: 'clock',
              title:
                '12 khách hàng quá hạn thanh toán, trong đó 3 khách hàng quá hạn trên một năm',
              figure: amt('-12345678901234', 'VND'),
              unit: 'VND',
              detail:
                'Lâu nhất: SINV-1046 của Công-ty-Cổ-phần-Thương-mại-Dịch-vụ-Kỹ-thuật-Nông-trại-Đồi-Thông-Xanh-(sample), quá hạn 340 ngày.',
              action: 'Xem ai còn nợ',
              to: '/overdue',
              tone: 'attention',
            }),
          ])
        ),
    },
  ],
  notApplicable: {
    disabled:
      'nothing to turn off: what the owner can’t act on isn’t shown under Needs you',
    loading:
      'the page shows its part loading in the card’s place (StateBlock), with the heading',
    error:
      'no error of its own: the page says what didn’t load (StateBlock), with Try again',
  },
});
