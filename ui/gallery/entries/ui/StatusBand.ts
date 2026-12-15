import { h } from 'vue';
import StatusBand from '../../../src/components/ui/StatusBand.vue';
import type { StatusItem } from '../../../src/components/ui/StatusBand.vue';
import { as, SIGNED_IN } from '../../as';
import { US_BAND, VN_BAND, VN_NEEDS } from '../../sample/home';
import { defineEntry } from '../../types';

const VN: StatusItem[] = [
  {
    key: 'closed',
    icon: 'lock-simple',
    label: 'Books closed',
    value: `To ${VN_BAND.closedTo}`,
    note: `${VN_BAND.openMonth} still open`,
    warn: true,
  },
  {
    key: 'bank',
    icon: 'bank',
    label: 'Bank reconciled',
    value: `To ${VN_BAND.bankTo}`,
  },
  {
    key: 'filing',
    icon: 'calendar-blank',
    label: 'Next return',
    value: `Due ${VN_NEEDS.filing.due}`,
    note: `${VN_NEEDS.filing.name}, ${VN_NEEDS.filing.period}`,
  },
  {
    key: 'agent',
    icon: 'robot',
    label: 'Your agent',
    value: `Last recorded ${VN_BAND.agentLast}`,
    to: '/activity',
    link: 'Agent activity',
  },
];

const US: StatusItem[] = [
  {
    key: 'closed',
    icon: 'lock-simple',
    label: 'Books closed',
    value: `To ${US_BAND.closedTo}`,
    note: 'Up to date',
  },
  {
    key: 'bank',
    icon: 'bank',
    label: 'Bank reconciled',
    value: `To ${US_BAND.bankTo}`,
  },
  {
    key: 'filing',
    icon: 'calendar-blank',
    label: 'Next filing',
    value: `Due ${US_BAND.filing.due}`,
    note: `${US_BAND.filing.name}, ${US_BAND.filing.period}`,
  },
  {
    key: 'agent',
    icon: 'robot',
    label: 'Your agent',
    value: `Last recorded ${US_BAND.agentLast}`,
    to: '/activity',
    link: 'Agent activity',
  },
];

export default defineEntry({
  id: 'status-band',
  title: 'Status band',
  group: 'Base components',
  source: 'ui/StatusBand.vue',
  about:
    'Where the books are, under Needs you on Home (G3 S8, D2): books closed to, bank reconciled to, the next filing, your agent’s last post; each an icon, a label, a value and a small line. One that is behind shows the warning icon and its line in the warn colour, in words; a normal fact is never red or amber. Four a row from 960 px of content, two from 480, one on a phone. A fact may lead somewhere (`to` and `link`, task hm6): one link under it (Month end, Bank, Agent activity). Home shows the next return for a household only (its returns calendar); a company has no due-date source.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'The Vietnamese sample: November still open (a warning)',
      render: () => as(SIGNED_IN.vnOwner, () => h(StatusBand, { items: VN })),
    },
    {
      id: 'clear',
      kind: 'other',
      label: 'The US sample: all up to date, no warning',
      render: () => as(SIGNED_IN.owner, () => h(StatusBand, { items: US })),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese: long labels and lines, one unbroken word',
      render: () =>
        as({ ...SIGNED_IN.vnOwner, lang: 'vi' }, () =>
          h(StatusBand, {
            items: [
              {
                key: 'closed',
                icon: 'lock-simple',
                label: 'Sổ sách đã khoá đến',
                value: 'Hết ngày 2026-10-31',
                note: 'Tháng 11 vẫn còn mở: 4 chứng từ nháp chưa ghi sổ',
                warn: true,
              },
              {
                key: 'bank',
                icon: 'bank',
                label: 'Đã đối chiếu ngân hàng đến',
                value: 'Hết ngày 2026-11-28',
                note: 'Tài-khoản-1121-Ngân-hàng-TMCP-Ngoại-thương-Việt-Nam-chi-nhánh-mẫu',
              },
              {
                key: 'filing',
                icon: 'calendar-blank',
                label: 'Kỳ khai thuế tiếp theo',
                value: 'Hạn 2026-12-20',
                note: 'Tờ khai thuế GTGT 01/GTGT, tháng 11 năm 2026 (khai theo tháng)',
              },
              {
                key: 'agent',
                icon: 'robot',
                label: 'Agent của bạn',
                value: 'Hôm nay, 18:32',
                to: '/activity',
                link: 'Hoạt động của agent',
              },
            ],
          })
        ),
    },
  ],
  notApplicable: {
    focus: 'facts, not controls: nothing in it takes focus',
    disabled: 'nothing to turn off',
    loading:
      'the page shows a StateBlock loading in its place (Home Screen, loading)',
    error:
      'no error of its own: the page shows a StateBlock that failed in its place, with Try again',
  },
});
