import { h } from 'vue';
import AnswerFiles from '../../src/components/AnswerFiles.vue';
import { as, SIGNED_IN } from '../as';
import { ANSWERS } from '../sample/asking';
import { defineEntry } from '../types';

const { files } = ANSWERS[0];
const at = (names: string[]) => () =>
  as(SIGNED_IN.owner, () =>
    h(AnswerFiles, {
      files: names.map((fileName) => ({ ...files[0], fileName })),
    })
  );

export default defineEntry({
  id: 'answer-files',
  title: 'Asking people: files of an answer',
  group: 'Approvals',
  source: 'AnswerFiles.vue',
  about:
    'The files that came with an answer (issue 310), by name. Nothing is fetched before a click.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Two files',
      render: at(['contract-sample.pdf', 'delivery-note.png']),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long name',
      render: at([`${'a-very-long-file-name-'.repeat(6)}sample.pdf`]),
    },
  ],
  notApplicable: {
    focus: 'Its names are Button, shown there.',
    disabled: 'Never: a file can always be asked for.',
    loading: 'The name’s Button spins, shown there.',
    error: 'One Alert under the names, shown there.',
  },
});
