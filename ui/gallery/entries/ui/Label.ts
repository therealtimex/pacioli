import { h } from 'vue';
import Input from '../../../src/components/ui/Input.vue';
import Label from '../../../src/components/ui/Label.vue';
import { LONG } from '../../demo';
import { defineEntry } from '../../types';

export default defineEntry({
  id: 'label',
  title: 'Label',
  group: 'Base components',
  source: 'ui/Label.vue',
  about:
    'A field’s name, tied to its control by `for`: a click on it focuses the field.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'With its field',
      render: () =>
        h('div', { class: 'space-y-1 max-w-md' }, [
          h(Label, { for: 'g-lb-1' }, () => 'Your name'),
          h(Input, { id: 'g-lb-1', modelValue: '' }),
        ]),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Long text',
      render: () =>
        h('div', { class: 'space-y-1 max-w-md' }, [
          h(Label, { for: 'g-lb-2' }, () => LONG),
          h(Input, { id: 'g-lb-2', modelValue: '' }),
        ]),
    },
  ],
  notApplicable: {
    focus: 'its field takes focus (Input)',
    disabled: 'its field is disabled (Input)',
    loading: 'not a control',
    error: 'the field’s error is a FieldError',
  },
});
