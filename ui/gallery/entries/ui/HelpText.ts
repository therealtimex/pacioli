import { h } from 'vue';
import HelpText from '../../../src/components/ui/HelpText.vue';
import Input from '../../../src/components/ui/Input.vue';
import Label from '../../../src/components/ui/Label.vue';
import { LONG } from '../../demo';
import { defineEntry } from '../../types';

const field = (id: string, hint: string) =>
  h('div', { class: 'space-y-1' }, [
    h(Label, { for: id }, () => 'Name'),
    h(Input, { id, modelValue: '', 'aria-describedby': `${id}-help` }),
    h(HelpText, { id: `${id}-help` }, () => hint),
  ]);

export default defineEntry({
  id: 'help-text',
  title: 'HelpText',
  group: 'Base components',
  source: 'ui/HelpText.vue',
  about: 'A hint under a field; the field points aria-describedby at it.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Under its field',
      render: () => field('g-ht-1', 'Your name, as decisions show it.'),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Long text',
      render: () => field('g-ht-2', LONG),
    },
  ],
  notApplicable: {
    focus: 'not a control',
    disabled: 'not a control',
    loading: 'not a control',
    error: 'an error is a FieldError',
  },
});
