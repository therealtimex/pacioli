import { h } from 'vue';
import FieldError from '../../../src/components/ui/FieldError.vue';
import Label from '../../../src/components/ui/Label.vue';
import Textarea from '../../../src/components/ui/Textarea.vue';
import { LONG } from '../../demo';
import { defineEntry } from '../../types';

const field = (
  id: string,
  value: string,
  attrs: Record<string, unknown> = {},
  after?: ReturnType<typeof h>
) =>
  h('div', { class: 'space-y-1 max-w-xl' }, [
    h(Label, { for: id }, () => 'Why you reject it'),
    h(Textarea, { id, modelValue: value, ...attrs }),
    ...(after ? [after] : []),
  ]);

export default defineEntry({
  id: 'textarea',
  title: 'Textarea',
  group: 'Base components',
  source: 'ui/Textarea.vue',
  about: 'Like Input, for a few lines: at least 80 px.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Empty, with a placeholder',
      render: () =>
        field('g-ta-1', '', { placeholder: 'The bill is for September' }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus',
      focus: 'textarea',
      render: () => field('g-ta-2', 'The bill is for September'),
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'Disabled',
      render: () =>
        field('g-ta-3', 'The bill is for September', { disabled: true }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'Error',
      render: () =>
        field(
          'g-ta-4',
          '',
          { 'aria-invalid': 'true', 'aria-describedby': 'g-ta-4-error' },
          h(
            FieldError,
            { field: 'reason', id: 'g-ta-4-error' },
            () => 'Say why you reject it.'
          )
        ),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Long text',
      render: () => field('g-ta-5', `${LONG}\n\n${LONG}`),
    },
  ],
  notApplicable: {
    loading:
      'a field never loads: the form shows a Skeleton until it has its data',
  },
});
