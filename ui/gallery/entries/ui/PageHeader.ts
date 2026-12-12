import { h } from 'vue';
import Badge from '../../../src/components/ui/Badge.vue';
import Button from '../../../src/components/ui/Button.vue';
import PageHeader from '../../../src/components/ui/PageHeader.vue';
import { LONG_WORD, PARTIES } from '../../demo';
import { defineEntry } from '../../types';

const BACK = { to: '/approvals', label: 'All approvals' };

/** A document's title: its type, then its id whole (an id never breaks). */
const docTitle = () => [
  'Sales invoice',
  ' ',
  h('span', { class: 'id whitespace-nowrap' }, 'SINV-1039'),
];

const reportActions = () => [
  h(Button, { variant: 'outline' }, () => 'Print'),
  h(Button, { variant: 'outline' }, () => 'Download CSV'),
];

export default defineEntry({
  id: 'page-header',
  title: 'PageHeader',
  group: 'Base components',
  source: 'ui/PageHeader.vue',
  about:
    'A page’s header: its one h1, a one-line intro, a link back to its list, a status beside the title and the page’s actions. Wide, the actions are on the right; when there isn’t room they wrap below the title.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Title only',
      render: () => h(PageHeader, { title: 'Overdue' }),
    },
    {
      id: 'intro',
      kind: 'other',
      label: 'With a one-line intro',
      render: () =>
        h(PageHeader, {
          title: 'Overdue',
          intro: 'Who owes you, and whom you owe, past the due date.',
        }),
    },
    {
      id: 'back',
      kind: 'other',
      label: 'With a link back to its list',
      render: () => h(PageHeader, { title: 'Review APR-1067', back: BACK }),
    },
    {
      id: 'status',
      kind: 'other',
      label: 'With a status beside the title (an id in the title)',
      render: () =>
        h(PageHeader, null, {
          title: docTitle,
          status: () => h(Badge, { variant: 'success' }, () => 'Paid'),
        }),
    },
    {
      id: 'actions',
      kind: 'other',
      label: 'With actions (Print, CSV, then the primary)',
      render: () =>
        h(
          PageHeader,
          { title: 'Sales invoices' },
          {
            actions: () => [
              ...reportActions(),
              h(
                Button,
                { to: '/new/sales-invoice' },
                () => 'New sales invoice'
              ),
            ],
          }
        ),
    },
    {
      id: 'everything',
      kind: 'other',
      label: 'Everything: back, title with an id, status, actions, intro',
      render: () =>
        h(
          PageHeader,
          {
            back: { to: '/overdue', label: 'Overdue' },
            intro: `Sent to ${PARTIES.customer} on 2026-10-21, due 2026-11-08.`,
          },
          {
            title: docTitle,
            status: () =>
              h(Badge, { variant: 'danger' }, () => '34 days overdue'),
            actions: () => [
              h(Button, { variant: 'outline' }, () => 'Print'),
              h(Button, { variant: 'outline' }, () => 'Record a payment'),
            ],
          }
        ),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Long: a Vietnamese title, intro, status and actions',
      render: () =>
        h(
          PageHeader,
          {
            back: {
              to: '/approvals',
              label: 'Tất cả yêu cầu',
            },
            title:
              'Báo cáo kết quả hoạt động kinh doanh theo từng tháng của Công ty TNHH Thương mại và Dịch vụ Mẫu Thuế (sample)',
            intro:
              'Từ 2026-01-01 đến 2026-12-12, theo VND, chưa gồm các bút toán kết chuyển cuối năm và các chứng từ còn là bản nháp.',
          },
          {
            status: () =>
              h(
                Badge,
                { variant: 'warning' },
                () => 'Sổ mới khóa đến 2026-10-31'
              ),
            actions: () => [
              h(Button, { variant: 'outline' }, () => 'In'),
              h(Button, { variant: 'outline' }, () => 'Tải xuống CSV'),
              h(Button, null, () => 'So sánh với năm 2025'),
            ],
          }
        ),
    },
    {
      id: 'long-word',
      kind: 'other',
      label: 'Long: one unbroken word in the title',
      render: () =>
        h(
          PageHeader,
          { title: LONG_WORD, intro: LONG_WORD },
          { actions: reportActions }
        ),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on the link back',
      focus: '[data-test=page-back]',
      render: () => h(PageHeader, { title: 'Review APR-1067', back: BACK }),
    },
    {
      id: 'focus-action',
      kind: 'other',
      label: 'Focus on an action',
      focus: '.ui-page-header-actions .ui-btn',
      render: () =>
        h(PageHeader, { title: 'Profit and loss' }, { actions: reportActions }),
    },
  ],
  notApplicable: {
    disabled: 'not a control; an action in it is disabled as its Button is',
    loading:
      'a page that can’t name itself yet shows its Skeleton in place of the header; the header comes with its title',
    error:
      'the header has no error of its own: a page’s error is an Alert under it',
  },
});
