import { h } from 'vue';
import BusyBand from '../../src/components/BusyBand.vue';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

/** Issue 303: why an answer takes so long. */
const band =
  (lang: 'en' | 'vi' | 'pl' = 'en') =>
  () =>
    as({ ...SIGNED_IN.owner, lang }, () => h(BusyBand, { busy: true }));

export default defineEntry({
  id: 'busy-band',
  title: 'Busy with a large batch',
  group: 'Setup',
  source: 'BusyBand.vue',
  about:
    'At the bottom of the window, over the page, once an answer has taken two seconds and Pacioli is approving or posting a large batch (issue 303): what is done here waits until it ends. It goes with the last answer that waited. A screen reader is told once.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'An answer waits',
      alone: true,
      render: band(),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      alone: true,
      render: band('vi'),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Polish',
      alone: true,
      render: band('pl'),
    },
  ],
  notApplicable: {
    focus: 'It is to read; nothing in it takes the focus.',
    disabled: 'It is to read.',
    loading: 'It is itself what is said while something loads.',
    error: 'It goes when the answer comes or fails; the page says what failed.',
  },
});
