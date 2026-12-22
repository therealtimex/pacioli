import { h } from 'vue';
import type { VNodeChild } from 'vue';
import LineDimensions from '../../src/components/LineDimensions.vue';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

/** Under its line, as an invoice item or a posting row shows it. */
const line = (row: Record<string, unknown>, lang?: 'vi') => (): VNodeChild =>
  as({ ...SIGNED_IN.vnOwner, lang }, () =>
    h('div', { class: 'text-sm' }, [
      h('span', { class: 'font-medium' }, 'Cà phê nhân Robusta, 650 kg'),
      h(LineDimensions, { row }),
    ])
  );
const BOTH = {
  costCenter: 'Cửa hàng Quận 1 (sample)',
  project: 'Tiệc cuối năm 2026 (sample)',
};

export default defineEntry({
  id: 'line-dimensions',
  title: 'Document: a line’s cost centre and project',
  group: 'Document',
  source: 'LineDimensions.vue',
  about:
    'A line’s cost centre and project, each only when set, under the line it belongs to (an invoice item, a journal line, a posting row); then a donor restriction, then what a cooperative’s line is for, each when set. On an approval they come from what was signed. Nothing is drawn for a line with none.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Cost centre and project',
      render: line(BOTH),
    },
    {
      id: 'cost-centre',
      kind: 'other',
      label: 'A cost centre only',
      render: line({ costCenter: BOTH.costCenter }),
    },
    {
      id: 'restriction',
      kind: 'other',
      label: 'A nonprofit’s line: project and donor restriction',
      render: line({
        project: 'Lantern parade 2027 (sample)',
        donorRestriction: 'Next year’s festival (sample)',
      }),
    },
    {
      id: 'purpose',
      kind: 'other',
      label: 'A cooperative’s line: what it is for',
      render: line({
        costCenter: BOTH.costCenter,
        cooperativePurpose: 'member-goods',
      }),
    },
    {
      id: 'none',
      kind: 'other',
      label: 'Neither: only the line, nothing under it',
      render: line({}),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Long names, one an unbroken word',
      render: line({ costCenter: LONG_WORD, project: BOTH.project }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      alone: true,
      render: line(BOTH, 'vi'),
    },
  ],
  notApplicable: {
    focus: 'Words only: nothing to act on.',
    disabled: 'Words only: nothing to act on.',
    loading: 'Shown with its line, never on its own.',
    error: 'What was signed: nothing to fail.',
  },
});
