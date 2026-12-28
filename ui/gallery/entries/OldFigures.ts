import { h, onMounted } from 'vue';
import OldFigures from '../../src/components/OldFigures.vue';
import { oldFigures } from '../../src/lib/oldFigures';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

const NOTHING = {
  shown: false,
  reading: false,
  failed: false,
  asks: false,
  outOfView: false,
  said: '',
};
/** The component starts afresh as it is mounted; the state is set after it. */
const line =
  (more: Partial<typeof NOTHING>, lang: 'en' | 'vi' | 'pl' = 'en') =>
  () =>
    as({ ...SIGNED_IN.owner, lang }, () =>
      h({
        setup() {
          onMounted(() => Object.assign(oldFigures, NOTHING, more));
          return () => h(OldFigures);
        },
      })
    );

export default defineEntry({
  id: 'old-figures',
  title: 'Figures that may be out of date',
  group: 'Statements',
  source: 'OldFigures.vue',
  about:
    'Under the title of a page with figures, about half a minute after something was posted or changed while the page is looked at (issue 284). The figures stay as they are until the person reads the page again. Not printed. A screen reader is told once.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Something changed',
      alone: true,
      render: line({ shown: true }),
    },
    {
      id: 'reading',
      kind: 'loading',
      label: 'The page is being read again',
      alone: true,
      render: line({ shown: true, reading: true }),
    },
    {
      id: 'failed',
      kind: 'error',
      label: 'Pacioli gave no answer',
      alone: true,
      render: line({ shown: true, failed: true }),
    },
    {
      id: 'typed',
      kind: 'other',
      label: 'Something is typed on the page: asked first',
      alone: true,
      render: line({ shown: true, asks: true }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      alone: true,
      render: line({ shown: true }, 'vi'),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Polish',
      alone: true,
      render: line({ shown: true }, 'pl'),
    },
  ],
  notApplicable: {
    focus: 'Its button and its question are the base ones.',
    disabled: 'Only while the page is read again, shown as loading.',
  },
});
