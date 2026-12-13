import { defineComponent, h, ref } from 'vue';
import type { VNodeChild } from 'vue';
import LineDimensionPicker from '../../src/components/LineDimensionPicker.vue';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

const OPTIONS = {
  costCenters: ['Cửa hàng Quận 1 (sample)', 'Cửa hàng Thủ Đức (sample)'],
  projects: ['Tiệc cuối năm 2026 (sample)'],
};
/** The picker under a draft line, its choices kept as the form keeps them. */
const picker = (
  idBase: string,
  o: {
    costCenter?: string;
    project?: string;
    options?: { costCenters: string[]; projects: string[] };
    issue?: (field: string) => string;
    alwaysProject?: boolean;
  } = {}
) =>
  defineComponent({
    setup() {
      const cc = ref(o.costCenter ?? '');
      const pj = ref(o.project ?? '');
      return () =>
        h('div', { class: 'rounded-md border border-border p-3 max-w-3xl' }, [
          h(LineDimensionPicker, {
            prefix: 'lines[0]',
            idBase,
            costCenter: cc.value,
            project: pj.value,
            options: o.options ?? OPTIONS,
            issue: o.issue ?? (() => ''),
            alwaysProject: o.alwaysProject,
            'onUpdate:costCenter': (v: string) => (cc.value = v),
            'onUpdate:project': (v: string) => (pj.value = v),
          }),
        ]);
    },
  });
const vn = (c: ReturnType<typeof picker>, lang?: 'vi') => (): VNodeChild =>
  as({ ...SIGNED_IN.vnOwner, lang }, () => h(c));

export default defineEntry({
  id: 'line-dimension-picker',
  title: 'Draft line: cost centre and project',
  group: 'Document',
  source: 'LineDimensionPicker.vue',
  about:
    'A draft line’s cost centre and project, under its other fields: each offers only what a line can take and is left out when there is nothing to offer. Blank: the cost centre is the item’s or the account’s, the project none. An association’s line always shows Component, with who adds them when there are none. Side by side from 640 px of window.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Both, blank',
      render: vn(picker('g-ldp-1')),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on Cost centre',
      focus: '#g-ldp-2-cc',
      render: vn(picker('g-ldp-2')),
    },
    {
      id: 'chosen',
      kind: 'other',
      label: 'Both chosen',
      render: vn(
        picker('g-ldp-3', {
          costCenter: OPTIONS.costCenters[1],
          project: OPTIONS.projects[0],
        })
      ),
    },
    {
      id: 'project-only',
      kind: 'other',
      label: 'No cost centres yet: Project only',
      render: vn(
        picker('g-ldp-4', {
          options: { costCenters: [], projects: OPTIONS.projects },
        })
      ),
    },
    {
      id: 'component',
      kind: 'other',
      label:
        'An association: Component always, with who adds them when there are none',
      render: vn(
        picker('g-ldp-5', {
          options: { costCenters: [], projects: [] },
          alwaysProject: true,
        })
      ),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'Refused at the field: a cost centre disabled since',
      render: vn(
        picker('g-ldp-6', {
          costCenter: OPTIONS.costCenters[0],
          issue: (f) =>
            f === 'lines[0].costCenter'
              ? '“Cửa hàng Quận 1 (sample)” is disabled: choose another cost centre.'
              : '',
        })
      ),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long name, one an unbroken word',
      render: vn(
        picker('g-ldp-7', {
          options: {
            costCenters: [...OPTIONS.costCenters, LONG_WORD],
            projects: OPTIONS.projects,
          },
          costCenter: LONG_WORD,
        })
      ),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese, an association’s line',
      alone: true,
      render: vn(
        picker('g-ldp-8', {
          options: { costCenters: OPTIONS.costCenters, projects: [] },
          alwaysProject: true,
        }),
        'vi'
      ),
    },
  ],
  notApplicable: {
    disabled:
      'Shown only on a line that can take them; the saved form disables the whole line.',
    loading:
      'Offered once the cost centres and projects have loaded; with none, it is left out.',
  },
});
