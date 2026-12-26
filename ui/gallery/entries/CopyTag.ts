import { h } from 'vue';
import CopyTag from '../../src/components/CopyTag.vue';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

/** Issue 376: which copy a file or a paper comes from. */
const tag = (lang?: 'vi' | 'pl') => () =>
  as(
    {
      ...SIGNED_IN.owner,
      lang,
      companyCopy: { id: '7bd2', name: 'Test copy', documents: 'read' },
    },
    () => h(CopyTag)
  );

export default defineEntry({
  id: 'copy-tag',
  title: 'From a copy, beside a download',
  group: 'Setup',
  source: 'CopyTag.vue',
  about:
    'Beside each button that saves or prints something in a copy (issue 376), since a file’s name can be changed afterwards. Not there in the books.',
  states: [
    { id: 'default', kind: 'default', label: 'In a copy', render: tag() },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      alone: true,
      render: tag('vi'),
    },
  ],
  notApplicable: {
    disabled: 'It is to read.',
    focus: 'Nothing in it takes the focus.',
    loading: 'It shows once the company is known.',
    error: 'It reads nothing.',
    long: 'The id is always four characters.',
  },
});
