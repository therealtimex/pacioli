import { defineComponent, h, ref } from 'vue';
import type { VNodeChild } from 'vue';
import Input from '../../../src/components/ui/Input.vue';
import Label from '../../../src/components/ui/Label.vue';
import SettingsGroup from '../../../src/components/ui/SettingsGroup.vue';
import SettingsRow from '../../../src/components/ui/SettingsRow.vue';
import { as, SIGNED_IN } from '../../as';
import { defineEntry } from '../../types';

/**
 * S7b: signed in as the sample owner, so the reason's help names them
 * ("Recorded as an approver action by …").
 */
const owner = (render: () => VNodeChild) => as(SIGNED_IN.owner, render);

/** A change row with a text field, saved at once (sample only). */
const TextRow = defineComponent({
  props: {
    idBase: { type: String, required: true },
    label: { type: String, required: true },
    start: { type: String, required: true },
    help: { type: String, default: '' },
    field: { type: String, required: true },
  },
  setup(p) {
    const now = ref(p.start);
    const edit = ref(p.start);
    const saved = ref('');
    return () =>
      h(
        SettingsRow,
        {
          kind: 'change',
          idBase: p.idBase,
          label: p.label,
          value: now.value,
          help: p.help,
          dirty: edit.value !== now.value,
          saved: saved.value,
          onOpen: () => {
            edit.value = now.value;
            saved.value = '';
          },
          onSave: () => {
            now.value = edit.value;
            saved.value = 'Saved.';
          },
        },
        () =>
          h('div', { class: 'space-y-1' }, [
            h(Label, { for: `${p.idBase}-field` }, () => p.field),
            h(Input, {
              id: `${p.idBase}-field`,
              modelValue: edit.value,
              'onUpdate:modelValue': (v: string) => (edit.value = v),
            }),
          ])
      );
  },
});

const company = () =>
  h(SettingsGroup, { idBase: 'g-company', title: 'Company' }, () => [
    h(TextRow, {
      idBase: 'g-company-name',
      label: 'Name',
      start: 'Sample Trading Co., Ltd.',
      field: 'Company name',
    }),
    h(TextRow, {
      idBase: 'g-company-email',
      label: 'Address, email and phone',
      start:
        '12 Sample Street, Ward 1, Ho Chi Minh City · books@sample.example',
      help: 'Printed on invoices and documents you send.',
      field: 'Address',
    }),
    h(SettingsRow, {
      kind: 'fixed',
      idBase: 'g-company-fixed',
      label: 'Country, currency, fiscal year and chart',
      value: 'Vietnam · VND · January to December · TT133',
      why: 'Set when the company was made.',
    }),
  ]);

export default defineEntry({
  id: 'settings-group',
  title: 'SettingsGroup',
  group: 'Base components',
  source: 'ui/SettingsGroup.vue',
  about:
    'A group of Settings (G3 S7, D4): its heading, then a card of SettingsRow, a line between each. One row is open at a time, across the page’s groups when the page provides it: opening another closes an unchanged one; an open row with edits asks to save or cancel first.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Company: two rows to change, one fixed (try Change on each)',
      render: () => owner(company),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the first Change',
      focus: '[data-test=setting-change]',
      render: () => owner(company),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese, with a long heading and intro',
      render: () =>
        as({ ...SIGNED_IN.owner, lang: 'vi' }, () =>
          h(
            SettingsGroup,
            {
              idBase: 'g-long-group',
              title:
                'Chủ sở hữu, thành viên và tỷ lệ phân bổ lợi nhuận của từng thành viên',
              intro:
                'Danh sách thành viên và tỷ lệ góp vốn dùng để phân bổ lợi nhuận cuối năm; mở danh sách để thêm hoặc sửa.',
            },
            () => [
              h(SettingsRow, {
                kind: 'open',
                idBase: 'g-long-members',
                label: 'Thành viên',
                value: '4 thành viên, tổng vốn góp 2.400.000.000 VND',
                to: '/members',
              }),
            ]
          )
        ),
    },
  ],
  notApplicable: {
    disabled: 'a group isn’t disabled; a viewer’s rows show no Change',
    loading: 'the page loads its settings before it draws its groups',
    error: 'a row says its own failure (SettingsRow, Not saved)',
  },
});
