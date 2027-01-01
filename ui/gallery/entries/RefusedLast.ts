import { h } from 'vue';
import RefusedLast from '../../src/components/RefusedLast.vue';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

const refused = (name: string, message: string) => ({
  at: '2026-06-07T04:00:00.000Z',
  schemaName: 'SalesInvoice',
  name,
  code: 'CONFLICT',
  message,
});
const one = refused('SINV-1001', 'Cancel payment PAY-1001 first.');
const shown = (
  props: InstanceType<typeof RefusedLast>['$props'],
  lang: 'en' | 'vi' | 'pl' = 'en'
) => as({ ...SIGNED_IN.vnOwner, lang }, () => h(RefusedLast, props));

export default defineEntry({
  id: 'refused-last',
  title: 'Approved, and refused at the last try',
  group: 'Document',
  source: 'RefusedLast.vue',
  about:
    'On an approval or a batch that still stands, when Pacioli refused the last try to post or cancel it: when, which document, and the server’s words. A batch says first how much of it is posted. It goes once a later try has worked. Display only.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A cancel',
      render: () => shown({ refusals: [one], cancel: true, byAgent: true }),
    },
    {
      id: 'post',
      kind: 'other',
      label: 'A draft that a person made and posts',
      render: () => shown({ refusals: [one] }),
    },
    {
      id: 'half',
      kind: 'other',
      label: 'A batch that stopped half way',
      render: () =>
        shown({
          refusals: [one],
          byAgent: true,
          batch: { posted: 3, documents: 5 },
        }),
    },
    {
      id: 'none',
      kind: 'other',
      label: 'A batch of which nothing is posted, in Vietnamese',
      render: () =>
        shown(
          {
            refusals: [one],
            byAgent: true,
            batch: { posted: 0, documents: 5 },
          },
          'vi'
        ),
    },
    {
      id: 'half-pl',
      kind: 'other',
      label: 'Half way, in Polish',
      render: () =>
        shown(
          {
            refusals: [one],
            byAgent: true,
            batch: { posted: 3, documents: 5 },
          },
          'pl'
        ),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long number',
      render: () =>
        shown({
          refusals: [refused(LONG_WORD, LONG_WORD)],
          byAgent: true,
          batch: { posted: 0, documents: 1 },
        }),
    },
  ],
  notApplicable: {
    focus: 'Its fold takes focus as every fold does.',
    disabled: 'Nothing here can be switched off.',
    loading: 'Shown with the page’s data, never on its own.',
    error: 'It reads what the page already has; the page shows its errors.',
  },
});
