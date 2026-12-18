import { h } from 'vue';
import type { VNodeChild } from 'vue';
import FilePicks from '../../src/components/FilePicks.vue';
import type { FileChip } from '../../src/lib/sources';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

/** A picked file of `size` bytes (the gallery never reads its content). */
const chip = (
  fileName: string,
  size: number,
  mediaType = 'application/pdf',
  renamedFrom?: string
): FileChip<File> => ({
  file: new File([new Uint8Array(size)], renamedFrom ?? fileName, {
    type: mediaType,
  }),
  fileName,
  mediaType,
  ...(renamedFrom ? { renamedFrom } : {}),
});
const TWO = [
  chip('hoa-don-dien-thang-9.pdf', 48212),
  chip('bang-phan-bo.xlsx', 18230, 'application/vnd.ms-excel'),
];
type Props = InstanceType<typeof FilePicks>['$props'];
const picks = (p: Props, lang?: 'vi') => (): VNodeChild =>
  as({ ...SIGNED_IN.vnOwner, lang }, () => h(FilePicks, p));

export default defineEntry({
  id: 'file-picks',
  title: 'Files chosen on a new draft (issue 231)',
  group: 'Document',
  source: 'FilePicks.vue',
  about:
    'On the New journal entry form, the files chosen before Save, as chips: name, size and Remove. Type and size are checked when picked; a name taken among the chips gets the next free one, said on its chip. Nothing is sent before the draft exists; Save sends them.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Two files chosen',
      render: picks({ modelValue: TWO }),
    },
    {
      id: 'empty',
      kind: 'other',
      label: 'None chosen: Attach and the types',
      render: picks({ modelValue: [] }),
    },
    {
      id: 'renamed',
      kind: 'other',
      label: 'A name taken: the next free one',
      render: picks({
        modelValue: [
          chip('scan.pdf', 48212),
          chip('scan (2).pdf', 51200, 'application/pdf', 'scan.pdf'),
        ],
      }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the first Remove',
      focus: '[data-test=pick-remove]',
      render: picks({ modelValue: TWO }),
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'While saving',
      render: picks({ modelValue: TWO, disabled: true }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long name, in Vietnamese',
      alone: true,
      render: picks(
        {
          modelValue: [
            chip(
              'hoa-don-gia-tri-gia-tang-cong-ty-trach-nhiem-huu-han-nong-trai-doi-thong-thang-chin-2026.pdf',
              9_800_000
            ),
          ],
        },
        'vi'
      ),
    },
  ],
  notApplicable: {
    loading:
      'Nothing is sent or read here: the chips wait for Save, and the form says what it is sending after it.',
    error:
      'Its only refusal is the alert listing the files not taken (type or size), drawn when files are picked; the screens’ pictures show it.',
  },
});
