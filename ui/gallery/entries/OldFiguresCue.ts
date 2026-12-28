import { h } from 'vue';
import BusyBand from '../../src/components/BusyBand.vue';
import OldFiguresCue from '../../src/components/OldFiguresCue.vue';
import { oldFigures } from '../../src/lib/oldFigures';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

const cue =
  (
    more: Partial<typeof oldFigures> = {},
    lang: 'en' | 'vi' | 'pl' = 'en',
    busy = false
  ) =>
  () =>
    as({ ...SIGNED_IN.owner, lang }, () => {
      Object.assign(oldFigures, {
        shown: true,
        outOfView: true,
        reading: false,
        failed: false,
        ...more,
      });
      return h(BusyBand, { busy }, () => h(OldFiguresCue));
    });

export default defineEntry({
  id: 'old-figures-cue',
  title: 'Figures that may be out of date, further down the page',
  group: 'Statements',
  source: 'OldFiguresCue.vue',
  about:
    'At the bottom of the window while the line under the title is scrolled out of view (issue 284). The page makes room for it. For the eye only: a screen reader and the keyboard have the line itself. Reading again from here leaves the page where it is.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Something changed',
      alone: true,
      render: cue(),
    },
    {
      id: 'reading',
      kind: 'loading',
      label: 'The page is being read again',
      alone: true,
      render: cue({ reading: true }),
    },
    {
      id: 'failed',
      kind: 'error',
      label: 'Pacioli gave no answer',
      alone: true,
      render: cue({ failed: true }),
    },
    {
      id: 'busy',
      kind: 'other',
      label: 'While an answer waits for a large batch',
      alone: true,
      render: cue({}, 'en', true),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      alone: true,
      render: cue({}, 'vi'),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Polish',
      alone: true,
      render: cue({}, 'pl'),
    },
  ],
  notApplicable: {
    focus: 'The keyboard has the line under the title instead.',
    disabled: 'Only while the page is read again, shown as loading.',
  },
});
