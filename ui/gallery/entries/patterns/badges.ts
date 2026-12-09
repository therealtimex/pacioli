import { h } from 'vue';
import Badge from '../../../src/components/ui/Badge.vue';
import StatusBadge from '../../../src/components/StatusBadge.vue';
import { t } from '../../../src/lib/session';
import { as, SIGNED_IN } from '../../as';
import type { SampleSession } from '../../as';
import { defineEntry } from '../../types';

/** Sign-ins' kinds as the Sign-ins page marks them (#95). */
const roles = (who: SampleSession = SIGNED_IN.owner) =>
  as(who, () =>
    h('div', { class: 'space-y-3' }, [
      h('div', { class: 'flex flex-wrap gap-2' }, [
        h(Badge, { variant: 'info' }, () => t('credentials.kind.approver')),
        h(Badge, { variant: 'outline' }, () => t('credentials.kind.viewer')),
      ]),
      h(
        'ul',
        { class: 'space-y-2' },
        [
          'app.role.owner',
          'app.role.namedApprover',
          'app.role.viewer',
          'app.role.cashier',
        ].map((k) =>
          h(
            'li',
            {
              class:
                'flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface p-3',
            },
            [
              h('span', { class: 'min-w-0 break-words' }, 'Sample sign-in'),
              h(Badge, { variant: 'outline' }, () => t(k)),
            ]
          )
        )
      ),
      h('div', { class: 'flex flex-wrap gap-2' }, [
        h(StatusBadge, { status: 'pending' }),
        h(StatusBadge, { status: 'posted' }),
        h(StatusBadge, { status: 'stale' }),
      ]),
    ])
  );

export default defineEntry({
  id: 'pattern-badges',
  title: 'Status and role badges',
  group: 'Patterns',
  source: 'components/ui/Badge.vue',
  about:
    'A request’s status (Status badge: every status there) and who a sign-in is (the Sign-ins page and the account menu), in Badge’s tones. Badge’s own variants are on its page.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Roles, and three statuses beside them',
      render: () => roles(),
    },
    {
      id: 'pl-long',
      kind: 'long',
      label: 'In Polish, the longest words, as cards (560, 390)',
      alone: true,
      render: () => roles({ ...SIGNED_IN.owner, lang: 'pl' }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      alone: true,
      render: () => roles({ ...SIGNED_IN.owner, lang: 'vi' }),
    },
  ],
  notApplicable: {
    focus: 'a badge is read, not focused',
    disabled: 'a badge is read, not used',
    loading: 'shown with its row',
    error: 'the danger tone is a status’s error (Status badge)',
  },
});
