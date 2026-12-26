import { h } from 'vue';
import type { WhyNotRecorded } from '../../../src/lib/till';
import NotRecorded from '../../../src/components/till/NotRecorded.vue';
import { defineEntry } from '../../types';

const dialog = (
  what: 'sale' | 'open' | 'close' | 'discard' | 'return',
  trying = false,
  detail = 'The server could not be reached.',
  why: WhyNotRecorded = 'noAnswer'
) =>
  h(NotRecorded, {
    open: true,
    what,
    why,
    trying,
    detail,
    requestKey: 'till-sale-7f3a',
  });

export default defineEntry({
  id: 'till-not-recorded',
  title: 'Not recorded',
  group: 'Till',
  source: 'till/NotRecorded.vue',
  about:
    'When a sale, an opening or a closing wasn’t recorded (#73): the till stops and offers Try again with the same request, so nothing is recorded twice.',
  states: [
    {
      id: 'sale',
      kind: 'default',
      label: 'A sale not recorded',
      alone: true,
      render: () => dialog('sale'),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on Try again',
      alone: true,
      focus: '.ui-dialog button',
      render: () => dialog('close'),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Trying again',
      alone: true,
      render: () => dialog('sale', true),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The closing, in the server’s words',
      alone: true,
      render: () =>
        dialog(
          'close',
          false,
          'internal_error: Internal error; the server log has the details',
          'failed'
        ),
    },
    {
      id: 'in-use',
      kind: 'error',
      label: 'Another program is using the company file',
      alone: true,
      render: () => dialog('sale', false, '', 'inUse'),
    },
  ],
  notApplicable: {
    disabled: 'Try again is the only way on; while trying it shows Loading',
    long: 'the server’s words wrap inside the dialog (error)',
  },
});
