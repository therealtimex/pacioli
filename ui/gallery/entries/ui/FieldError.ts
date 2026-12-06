import { h } from 'vue';
import FieldError from '../../../src/components/ui/FieldError.vue';
import Input from '../../../src/components/ui/Input.vue';
import Label from '../../../src/components/ui/Label.vue';
import { LONG } from '../../demo';
import { defineEntry } from '../../types';

const field = (id: string, message: string) =>
  h('div', { class: 'space-y-1' }, [
    h(Label, { for: id }, () => 'Reason'),
    h(Input, {
      id,
      modelValue: '',
      'aria-invalid': 'true',
      'aria-describedby': `${id}-error`,
    }),
    h(FieldError, { field: 'reason', id: `${id}-error` }, () => message),
  ]);

export default defineEntry({
  id: 'field-error',
  title: 'FieldError',
  group: 'Base components',
  source: 'ui/FieldError.vue',
  about:
    'A required field left empty, said next to the field and announced once.',
  states: [
    {
      id: 'default',
      kind: 'error',
      label: 'Under its field',
      render: () => field('g-fe-1', 'Say why you approve.'),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Long text',
      render: () => field('g-fe-2', LONG),
    },
  ],
  notApplicable: {
    default: 'it is the error state of a field: shown under "Under its field"',
    focus: 'the field takes focus (Input), not the message',
    disabled: 'not a control',
    loading: 'not a control',
  },
});
