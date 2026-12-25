import { h } from 'vue';
import StatusBadge from '../../src/components/StatusBadge.vue';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

/** Every word an approval's badge shows (lib/statusShown). */
const STATUSES = [
  'pending',
  'unverifiable',
  'approved',
  'posted',
  'partly-posted',
  'rejected',
  'cancelled',
  'invalid',
  'stale',
  'outOfDate',
  'cantPost',
  'overruled',
  'wontPost',
  'wontUse',
  'lapsed',
  'unused',
  'superseded',
];

const all = () =>
  h('div', { class: 'flex flex-wrap gap-2' }, [
    ...STATUSES.map((s) => h(StatusBadge, { status: s })),
    h(StatusBadge, { status: 'pending', askedAgainAs: 'APR-0002' }),
    h(StatusBadge, { status: 'approved', overruled: true }),
    h(StatusBadge, { status: 'approved', wontPost: 2 }),
  ]);

/** As the inbox's cards draw them at narrow widths: a row per request. */
const cards = () =>
  h(
    'ul',
    { class: 'space-y-2' },
    STATUSES.map((s) =>
      h(
        'li',
        {
          class:
            'flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface p-3',
        },
        [
          h('span', { class: 'min-w-0 break-words' }, 'SINV-0042'),
          h(StatusBadge, { status: s }),
        ]
      )
    )
  );

export default defineEntry({
  id: 'status-badge',
  title: 'Status badge',
  group: 'Shell',
  source: 'StatusBadge.vue',
  about:
    'An approval’s state in the status colours: waiting, or approved while a rejection counts, is warning; approved and posted, success; rejected, stale, can’t post, lapsed or invalid, danger; superseded, unused and Asked again, neutral.',
  states: [
    {
      id: 'every-status',
      kind: 'default',
      label: 'Every status, and Asked again',
      render: all,
    },
    {
      id: 'pl-long',
      kind: 'long',
      label: 'In Polish, the longest words, as the inbox’s cards (560, 390)',
      alone: true,
      render: () => as({ ...SIGNED_IN.owner, lang: 'pl' }, cards),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      alone: true,
      render: () => as({ ...SIGNED_IN.owner, lang: 'vi' }, all),
    },
  ],
  notApplicable: {
    focus: 'a badge is read, not focused',
    disabled: 'a badge is read, not used',
    loading: 'shown with its row',
    error: 'the danger states are its errors (every status)',
  },
});
