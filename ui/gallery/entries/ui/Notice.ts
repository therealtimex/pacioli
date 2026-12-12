import { h } from 'vue';
import Button from '../../../src/components/ui/Button.vue';
import Card from '../../../src/components/ui/Card.vue';
import Notice from '../../../src/components/ui/Notice.vue';
import PageHeader from '../../../src/components/ui/PageHeader.vue';
import { as, SIGNED_IN } from '../../as';
import { defineEntry } from '../../types';

const stop = (action = true) =>
  h(
    Notice,
    { level: 'stop', title: 'You can’t close November yet' },
    {
      default: () =>
        'PAY-1412 is dated in November and still waits for your approval.',
      ...(action
        ? { action: () => h(Button, { size: 'sm' }, () => 'Review PAY-1412') }
        : {}),
    }
  );

/** Where each level goes on a page. */
const page = () =>
  h('div', { class: 'space-y-4' }, [
    h(PageHeader, { title: 'Month end' }),
    stop(),
    h(Card, { class: 'p-4 space-y-3' }, () => [
      h('h2', { class: 'font-semibold' }, 'Bank'),
      h(
        Notice,
        { level: 'attention' },
        () => '3 lines of the November statement have no match yet.'
      ),
      h(
        Notice,
        { level: 'note' },
        () => 'Reconciled up to 2026-11-28, that day included.'
      ),
    ]),
  ]);

export default defineEntry({
  id: 'notice',
  title: 'Notice',
  group: 'Base components',
  source: 'ui/Notice.vue',
  about:
    'How much a message asks of the owner (D5): stop leads the page under its header (the owner can’t go on, or data is at risk; one at most), attention sits in the card it concerns, note is a quiet line by what it explains. Alert is the box.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label:
        'The three levels where they go: stop under the header, attention and note in their card',
      render: page,
    },
    {
      id: 'stop',
      kind: 'error',
      label: 'Stop, with the one action that fixes it',
      render: () => stop(),
    },
    {
      id: 'attention',
      kind: 'other',
      label: 'Attention, with an action',
      render: () =>
        h(Card, { class: 'p-4 space-y-3' }, () => [
          h('h2', { class: 'font-semibold' }, 'Drafts'),
          h(
            Notice,
            { level: 'attention' },
            {
              default: () => '6 drafts dated in November aren’t posted yet.',
              action: () =>
                h(
                  Button,
                  { size: 'sm', variant: 'outline' },
                  () => 'See the drafts'
                ),
            }
          ),
        ]),
    },
    {
      id: 'note',
      kind: 'other',
      label: 'Note, with a link',
      render: () =>
        h(
          Notice,
          { level: 'note' },
          {
            default: () => 'The books are closed up to 2026-10-31.',
            action: () =>
              h('a', { class: 'link', href: '#month-end' }, 'Month end'),
          }
        ),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on a stop’s action',
      focus: '[data-level="stop"] .ui-btn',
      render: () => stop(),
    },
    {
      id: 'vi-long',
      kind: 'long',
      label: 'In Vietnamese: a long stop, an attention and a note',
      alone: true,
      render: () =>
        as({ ...SIGNED_IN.owner, lang: 'vi' }, () =>
          h('div', { class: 'space-y-4' }, [
            h(
              Notice,
              {
                level: 'stop',
                title:
                  'Chưa thể khóa sổ tháng 11 năm 2026 của Công ty TNHH Thương mại và Dịch vụ Mẫu Thuế (sample)',
              },
              {
                default: () =>
                  'Phiếu chi PAY-1412 ngày 2026-11-28 vẫn đang chờ chủ doanh nghiệp duyệt. Khi phiếu này được duyệt hoặc từ chối, bạn có thể khóa sổ tháng 11 và lập tờ khai thuế giá trị gia tăng 01/GTGT.',
                action: () =>
                  h(Button, { size: 'sm' }, () => 'Xem phiếu chi PAY-1412'),
              }
            ),
            h(
              Notice,
              { level: 'attention' },
              () =>
                '6 chứng từ nháp ghi ngày trong tháng 11 chưa được ghi sổ; hãy duyệt hoặc xóa chúng trước khi khóa sổ.'
            ),
            h(
              Notice,
              { level: 'note' },
              () =>
                'Sổ sách đã khóa đến hết ngày 2026-10-31; các chứng từ ghi ngày từ đó trở về trước không thể thay đổi.'
            ),
          ])
        ),
    },
  ],
  notApplicable: {
    disabled: 'a notice is never turned off: it goes once its cause has gone',
    loading: 'shown once the page knows; nothing while it loads (StateBlock)',
  },
});
