import { h } from 'vue';
import FieldError from '../../../src/components/ui/FieldError.vue';
import Input from '../../../src/components/ui/Input.vue';
import Label from '../../../src/components/ui/Label.vue';
import { LONG } from '../../demo';
import { defineEntry } from '../../types';

const field = (
  id: string,
  value: string,
  attrs: Record<string, unknown> = {},
  after?: ReturnType<typeof h>
) =>
  h('div', { class: 'space-y-1 max-w-md' }, [
    h(Label, { for: id }, () => 'Reason'),
    h(Input, { id, modelValue: value, ...attrs }),
    ...(after ? [after] : []),
  ]);

export default defineEntry({
  id: 'input',
  title: 'Input',
  group: 'Base components',
  source: 'ui/Input.vue',
  about:
    'A one-line field: 40 px (36 with size sm), a 1 px border and a focus ring.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Empty, with a placeholder',
      render: () =>
        field('g-in-1', '', { placeholder: 'Checked against the bill' }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus',
      focus: 'input',
      render: () => field('g-in-2', 'Checked against the bill'),
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'Disabled',
      render: () =>
        field('g-in-3', 'Checked against the bill', { disabled: true }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'Error',
      render: () =>
        field(
          'g-in-4',
          '',
          { 'aria-invalid': 'true', 'aria-describedby': 'g-in-4-error' },
          h(
            FieldError,
            { field: 'reason', id: 'g-in-4-error' },
            () => 'Say why you approve.'
          )
        ),
    },
    {
      id: 'small',
      kind: 'other',
      label: 'Size sm',
      render: () =>
        field('g-in-5', '420.00', { size: 'sm', inputmode: 'decimal' }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Long value',
      render: () => field('g-in-6', LONG),
    },
  ],
  notApplicable: {
    loading:
      'a field never loads: the form shows a Skeleton until it has its data',
  },
});
