import { defineComponent, h, onMounted, ref } from 'vue';
import type { PropType, VNodeChild } from 'vue';
import FieldError from '../../../src/components/ui/FieldError.vue';
import Label from '../../../src/components/ui/Label.vue';
import Select from '../../../src/components/ui/Select.vue';
import SettingsGroup from '../../../src/components/ui/SettingsGroup.vue';
import SettingsRow from '../../../src/components/ui/SettingsRow.vue';
import { as, SIGNED_IN } from '../../as';
import { defineEntry } from '../../types';

/**
 * S7b: signed in as the sample owner, so the reason's help names them
 * ("Recorded as an approver action by …").
 */
const owner = (render: () => VNodeChild) => as(SIGNED_IN.owner, render);

const CHOICES = [
  ['any', 'Any approver'],
  ['owner', 'The owner only'],
];
const words = (v: string) => CHOICES.find((c) => c[0] === v)?.[1] ?? v;

/**
 * One change row that works as on a page: Change, the field, a reason,
 * Save (a moment of saving, then saved, or `fail`'s words), Cancel.
 */
const ChangeRow = defineComponent({
  props: {
    idBase: { type: String, default: 'g-drafts-for' },
    startOpen: { type: Boolean, default: false },
    saving: { type: Boolean, default: false },
    fail: { type: String, default: '' },
    saved: {
      type: [String, Boolean] as PropType<string | boolean>,
      default: '',
    },
    readOnly: { type: Boolean, default: false },
    edit: { type: String, default: '' },
    /** Task set3 (Q6): a refusal its field says (the row stays open). */
    fieldFail: { type: String, default: '' },
  },
  setup(p) {
    const now = ref('any');
    const field = ref(p.edit || now.value);
    const saving = ref(p.saving);
    // The failed state starts with its failure shown.
    const error = ref(p.fail);
    const saved = ref<string | boolean>(p.saved);
    // The refused state starts refused, as the failed one starts failed.
    const fieldWords = ref(p.fieldFail);
    const save = () => {
      saving.value = true;
      error.value = '';
      fieldWords.value = '';
      setTimeout(() => {
        if (p.fieldFail && field.value === p.edit) {
          fieldWords.value = p.fieldFail;
        } else if (!p.fail) {
          now.value = field.value;
          saved.value = `Saved: drafts now go to ${words(
            now.value
          ).toLowerCase()} (recorded as AA-0142).`;
        } else error.value = p.fail;
        saving.value = false;
      }, 700);
    };
    return () =>
      h(
        SettingsRow,
        {
          kind: 'change',
          idBase: p.idBase,
          label: 'Whom the agent drafts for',
          value: words(now.value),
          help: 'Who sees the agent’s drafts first and approves them.',
          dirty: field.value !== now.value,
          saving: saving.value,
          error: error.value,
          fieldError: !!fieldWords.value,
          saved: saved.value,
          readOnly: p.readOnly,
          startOpen: p.startOpen,
          onSave: save,
          onOpen: () => {
            field.value = now.value;
            saved.value = '';
          },
        },
        () =>
          h('div', { class: 'space-y-1' }, [
            h(Label, { for: `${p.idBase}-field` }, () => 'Drafts go to'),
            h(
              Select,
              {
                id: `${p.idBase}-field`,
                modelValue: field.value,
                'aria-invalid': fieldWords.value ? true : undefined,
                'aria-describedby': fieldWords.value
                  ? `${p.idBase}-field-error`
                  : undefined,
                'onUpdate:modelValue': (v: string) => {
                  field.value = v;
                  fieldWords.value = '';
                },
              },
              () => CHOICES.map(([v, w]) => h('option', { value: v }, w))
            ),
            fieldWords.value
              ? h(
                  FieldError,
                  { id: `${p.idBase}-field-error`, field: 'drafts' },
                  () => fieldWords.value
                )
              : null,
          ])
      );
  },
});

const agent = () =>
  h(SettingsRow, {
    kind: 'agent',
    idBase: 'g-exchange',
    label: 'Exchange gain and loss',
    value: '515 Financial income · 635 Financial expenses',
    help: 'Where Pacioli posts the difference when a foreign invoice is paid at another rate.',
  });

const agentLinked = () =>
  h(SettingsRow, {
    kind: 'agent',
    idBase: 'g-cit-choices',
    label: 'CIT return choices',
    value: 'Rate 20%, Q1 paid 12,400,000 VND',
    to: '/cit-return',
    linkLabel: 'CIT return',
  });

const fixed = () =>
  h(SettingsRow, {
    kind: 'fixed',
    idBase: 'g-currency',
    label: 'Country, currency, fiscal year and chart',
    value: 'Vietnam · VND · 2026-01-01 to 2026-12-31 · TT133',
    why: 'Set when the company was made; the books are kept in them.',
  });

const register = () =>
  h(SettingsRow, {
    kind: 'open',
    idBase: 'g-sign-ins',
    label: 'Sign-ins',
    value: '3 people: 2 approvers, 1 viewer',
    help: 'Who can sign in, and what each can do.',
    to: '/settings/sign-ins',
  });

const elsewhere = () =>
  h(SettingsRow, {
    kind: 'open',
    idBase: 'g-closed',
    label: 'Books closed up to',
    value: '2026-10-31',
    to: '/month-end',
    linkLabel: 'Month end',
  });

/**
 * Task set3 (Product/UX Q1): an open row with no page of its own yet: the
 * register's forms sit in its body, under the summary.
 */
const withBody = () =>
  h(
    SettingsRow,
    {
      kind: 'open',
      idBase: 'g-partners',
      label: 'Partners',
      value: 'Ann Lee: 60% · Ben Ortiz: 40%',
      help: 'Who the partners are and how profit and losses are shared.',
    },
    {
      body: () =>
        h('div', { class: 'space-y-2 text-sm' }, [
          h(
            'h4',
            { class: 'font-semibold' },
            'Record a change in the partners'
          ),
          h(
            'p',
            { class: 'text-text-muted' },
            'The register’s own form goes here, as on its card.'
          ),
        ]),
    }
  );

/** Two rows, the first open with an edit: the second asks, and waits. */
const Busy = defineComponent({
  setup() {
    const second = ref<{ start(): void } | null>(null);
    onMounted(() => setTimeout(() => second.value?.start(), 50));
    return () =>
      h(SettingsGroup, { idBase: 'g-busy', title: 'Approvals' }, () => [
        h(ChangeRow, { idBase: 'g-busy-a', startOpen: true, edit: 'owner' }),
        h(SettingsRow, {
          ref: second,
          kind: 'change',
          idBase: 'g-busy-b',
          label: 'Second approver',
          value: 'Off',
          help: 'Nobody approves a draft they made: someone else must.',
        }),
      ]);
  },
});

export default defineEntry({
  id: 'settings-row',
  title: 'SettingsRow',
  group: 'Base components',
  source: 'ui/SettingsRow.vue',
  about:
    'One setting as a row (G3 S7, D4): its name, what it is now, what it does, then Change (opens in place: the field, one reason, Save and Cancel), “Set by your agent”, “Fixed” with why, or Open for a register or what another page keeps. In a SettingsGroup one row is open at a time.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Change, closed: try it (Save takes a moment, then says so)',
      render: () => owner(() => h(ChangeRow)),
    },
    {
      id: 'kinds',
      kind: 'other',
      label:
        'Each kind: change, set by your agent (with and without a link), fixed, open (a register, and another page’s)',
      render: () =>
        owner(() =>
          h(SettingsGroup, { idBase: 'g-kinds', title: 'The kinds' }, () => [
            h(ChangeRow),
            agent(),
            agentLinked(),
            fixed(),
            register(),
            elsewhere(),
          ])
        ),
    },
    {
      id: 'open',
      kind: 'other',
      label: 'Open: the field, the reason, Save and Cancel',
      render: () =>
        owner(() => h(ChangeRow, { startOpen: true, edit: 'owner' })),
    },
    {
      id: 'saving',
      kind: 'loading',
      label: 'Saving: Save waits',
      render: () =>
        owner(() =>
          h(ChangeRow, { startOpen: true, edit: 'owner', saving: true })
        ),
    },
    {
      id: 'saved',
      kind: 'other',
      label: 'Saved: closed, and said politely',
      render: () =>
        owner(() =>
          h(ChangeRow, {
            saved:
              'Saved: drafts now go to the owner only (recorded as AA-0142).',
          })
        ),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'Not saved: why, and the row stays open',
      render: () =>
        owner(() =>
          h(ChangeRow, {
            startOpen: true,
            edit: 'owner',
            fail: 'This device’s approval key didn’t sign the change. Open Settings on the device that has the key.',
          })
        ),
    },
    {
      id: 'refused-field',
      kind: 'other',
      label:
        'Refused at a field: said there, the row stays open, no box, the reason kept',
      render: () =>
        owner(() =>
          h(ChangeRow, {
            startOpen: true,
            edit: 'owner',
            fieldFail:
              'The owner can’t be chosen while a second approver is off.',
          })
        ),
    },
    {
      id: 'body',
      kind: 'other',
      label: 'An open row with its forms in the body (no page yet)',
      render: () =>
        owner(() =>
          h(
            SettingsGroup,
            { idBase: 'g-body', title: 'Owners and members' },
            () => withBody()
          )
        ),
    },
    {
      id: 'busy',
      kind: 'other',
      label:
        'One open at a time: the open row has an edit, so it asks to save or cancel first',
      render: () => owner(() => h(Busy)),
    },
    {
      id: 'read-only',
      kind: 'disabled',
      label: 'A viewer: the value, no Change',
      render: () => owner(() => h(ChangeRow, { readOnly: true })),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese: long label, value and help, open',
      render: () =>
        as({ ...SIGNED_IN.owner, lang: 'vi' }, () =>
          h(SettingsGroup, { idBase: 'g-long', title: 'Công ty' }, () => [
            h(SettingsRow, {
              kind: 'change',
              idBase: 'g-long-address',
              label:
                'Địa chỉ, thư điện tử và số điện thoại của công ty in trên hóa đơn',
              value:
                'Tầng 12, Tòa nhà Mẫu Thuế, 123 Đường Nguyễn Văn Mẫu, Phường Bến Nghé, Quận 1, Thành phố Hồ Chí Minh · ketoan.congtymauthue@mauthue.example · 028 0000 0000',
              help: 'In trên hóa đơn và chứng từ gửi khách hàng; đổi địa chỉ làm các phê duyệt chưa ghi sổ phải duyệt lại.',
              startOpen: true,
            }),
            h(SettingsRow, {
              kind: 'fixed',
              idBase: 'g-long-fixed',
              label: 'Quốc gia, tiền tệ, năm tài chính và hệ thống tài khoản',
              value: 'Việt Nam · VND · 2026-01-01 đến 2026-12-31 · TT133',
              why: 'Đặt khi tạo công ty; sổ sách được ghi theo các thông tin này.',
            }),
          ])
        ),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on Change',
      focus: '[data-test=setting-change]',
      render: () => owner(() => h(ChangeRow)),
    },
    {
      id: 'focus-edit',
      kind: 'other',
      label: 'Keyboard focus in the open row’s reason',
      focus: '[data-test=setting-reason]',
      render: () =>
        owner(() => h(ChangeRow, { startOpen: true, edit: 'owner' })),
    },
  ],
});
