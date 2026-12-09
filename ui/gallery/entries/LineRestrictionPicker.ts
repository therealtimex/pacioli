import { h } from 'vue';
import LineRestrictionPicker from '../../src/components/LineRestrictionPicker.vue';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

const OPTIONS = ['Next year’s festival', 'Lantern parade 2027'];
const picker = (
  idBase: string,
  modelValue = '',
  issue: (f: string) => string = () => '',
  options = OPTIONS
) =>
  h(LineRestrictionPicker, {
    prefix: 'lines[1]',
    idBase,
    modelValue,
    options,
    issue,
  });

export default defineEntry({
  id: 'line-restriction-picker',
  title: 'Journal line: donor restriction',
  group: 'Document',
  source: 'LineRestrictionPicker.vue',
  about:
    'A nonprofit’s journal line on income or net assets names its donor restriction (#90); blank is without donor restrictions.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Without',
      render: () => picker('g-lrp-1'),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus',
      focus: '#g-lrp-2-dr',
      render: () => picker('g-lrp-2'),
    },
    {
      id: 'chosen',
      kind: 'other',
      label: 'A restriction chosen',
      render: () => picker('g-lrp-3', 'Next year’s festival'),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'Refused: retired',
      render: () =>
        picker(
          'g-lrp-4',
          'Lantern parade 2027',
          () => '“Lantern parade 2027” is retired.'
        ),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long name',
      render: () =>
        picker('g-lrp-5', LONG_WORD, () => '', [...OPTIONS, LONG_WORD]),
    },
  ],
  notApplicable: {
    disabled:
      'shown only on a line that can name a restriction; the saved form disables the whole line',
    loading:
      'offered once the restrictions have loaded; an empty list still offers Without',
  },
});
