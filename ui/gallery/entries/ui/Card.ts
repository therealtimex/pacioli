import { h, resolveComponent } from 'vue';
import Card from '../../../src/components/ui/Card.vue';
import { COMPANY, LONG } from '../../demo';
import { defineEntry } from '../../types';

const body = (title: string, text: string) => [
  h('h3', { class: 'font-semibold' }, title),
  h('p', { class: 'text-sm text-text-muted mt-1' }, text),
];

export default defineEntry({
  id: 'card',
  title: 'Card',
  group: 'Base components',
  source: 'ui/Card.vue',
  about:
    'A bordered surface. Padding is the caller’s (p-4 on a phone, more from sm). As a link, the whole card opens something.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Default',
      render: () =>
        h(Card, { class: 'p-4 sm:p-6' }, () =>
          body(
            COMPANY.companyName,
            `${COMPANY.country} · ${COMPANY.currency} · fiscal year from ${
              COMPANY.fiscalYearStart ?? ''
            }`
          )
        ),
    },
    {
      id: 'link',
      kind: 'focus',
      label: 'As a link, focused',
      focus: 'a',
      render: () =>
        h(
          Card,
          {
            as: resolveComponent('router-link'),
            to: '/approvals',
            class: 'block p-4 sm:p-6',
          },
          () => body('Approvals', '1 waiting')
        ),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Long text',
      render: () =>
        h(Card, { class: 'p-4 sm:p-6' }, () => body(COMPANY.companyName, LONG)),
    },
  ],
  notApplicable: {
    disabled: 'not a control',
    loading: 'a card that loads shows a Skeleton inside it',
    error: 'a card that fails shows an Alert inside it',
  },
});
