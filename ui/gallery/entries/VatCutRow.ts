import { h } from 'vue';
import VatCutRow from '../../src/components/VatCutRow.vue';
import type { VatCutSettings } from '../../src/lib/api';
import { as, SIGNED_IN, steps } from '../as';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

/**
 * Issue 258: Vietnam's 8 % VAT rate, a change row in Settings' Tax group.
 * Made-up items, orders and legal texts.
 */
const names = (n: number, of: string) =>
  Array.from({ length: n }, (_x, i) => ({ name: `${of} ${i + 1}` }));
const RUNS: VatCutSettings = {
  inForce: true,
  through: '2026-12-31',
  basis: '174/2025/NĐ-CP',
  recorded: [],
  counts: { items: 3, recurring: 1, orders: 2, quotes: 0, drafts: 0 },
  items: [{ name: 'Bàn gỗ' }, { name: 'Ghế gỗ' }, { name: 'Kệ sách' }],
  recurring: [{ name: 'Thuê thiết bị' }],
  orders: [{ name: 'SO-1004' }, { name: 'SO-1007' }],
  quotes: [],
  drafts: [],
};
const NONE: VatCutSettings = {
  ...RUNS,
  counts: { items: 0, recurring: 0, orders: 0, quotes: 0, drafts: 0 },
  items: [],
  recurring: [],
  orders: [],
};
const ENDED: VatCutSettings = {
  ...RUNS,
  inForce: false,
  counts: { ...RUNS.counts, drafts: 1 },
  drafts: [{ name: 'SINV-1042' }],
};
const LONG: VatCutSettings = {
  ...RUNS,
  counts: { ...RUNS.counts, items: 48 },
  items: names(48, 'Bàn làm việc gỗ sồi có ngăn kéo cỡ lớn số'),
};
const EXTENDED: VatCutSettings = {
  ...RUNS,
  through: '2027-06-30',
  basis: 'Nghị quyết mẫu 999/2026/QH16',
  recorded: [
    {
      from: '2027-01-01',
      through: '2027-06-30',
      basis: 'Nghị quyết mẫu 999/2026/QH16',
    },
  ],
};
const SAVED = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0258',
  vatCutExtensionsRequest: { changed: true, actionId: 'APA-0258', words: '' },
};
const OPEN = ['#vat-cut-change'];
const REASON: [string, string] = [
  '#vat-cut-reason',
  'Nghị quyết mới của Quốc hội (mẫu)',
];
const SAVE = '[data-row=vat-cut] [data-test=setting-save]';

const row =
  (
    value: VatCutSettings,
    o: {
      owner?: boolean;
      a?: Answers;
      act?: (string | [string, string])[];
    } = {}
  ) =>
  () =>
    as(SIGNED_IN.vnOwner, () =>
      answered(o.a ?? { setApprovalSettings: SAVED }, () =>
        steps(o.act ?? [], () =>
          h(VatCutRow, {
            value,
            owner: o.owner ?? true,
            reload: () => Promise.resolve(true),
          })
        )
      )
    );

export default defineEntry({
  id: 'vat-cut-row',
  title: 'Settings: the 8% VAT rate',
  group: 'Setup',
  source: 'VatCutRow.vue',
  about:
    'Settings’ Tax group, Vietnam (issue 258): the 8% VAT rate’s last day and legal text, and what is still on it, by name (ten a list, and “Show all” for the rest). The owner records an extension here: its last day, the resolution or decree and, after a gap, its first day; the whole answer is saved each time, so a mistake is corrected in the same form. A refusal is said at its field. Anyone else reads it.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Still in force; what is on it',
      render: row(RUNS),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Change, focused',
      render: row(RUNS),
      focus: '#vat-cut-change',
    },
    { id: 'none', kind: 'other', label: 'Nothing on 8%', render: row(NONE) },
    {
      id: 'own-template',
      kind: 'other',
      label: 'Only the company’s own template at 8%',
      render: row({
        ...NONE,
        ownTemplates: {
          names: ['GTGT 8% (riêng)'],
          items: [{ name: 'Bàn gỗ' }, { name: 'Ghế gỗ' }],
          recurring: [{ name: 'Thuê thiết bị' }],
        },
      }),
    },
    {
      id: 'own-template-too',
      kind: 'other',
      label: 'Two of its own beside what is listed',
      render: row({
        ...ENDED,
        ownTemplates: {
          names: ['GTGT 8% (riêng)', 'Thuế bán lẻ 8% cửa hàng Mẫu'],
          items: names(12, 'Tủ hồ sơ gỗ sồi cỡ lớn số'),
          recurring: [],
        },
      }),
    },
    {
      id: 'ended',
      kind: 'other',
      label: 'Ended, with a draft dated after it',
      render: row(ENDED),
    },
    {
      id: 'on-revenue',
      kind: 'other',
      label: 'Ended, for a company that pays VAT on its revenue',
      render: row({ ...ENDED, onRevenue: true }),
    },
    {
      id: 'again',
      kind: 'other',
      label: 'Ended, and an extension recorded that is still to come',
      render: row({
        ...ENDED,
        today: '2027-01-20',
        recorded: [
          {
            from: '2027-02-01',
            through: '2027-06-30',
            basis: 'Nghị quyết mẫu 999/2027/QH16',
          },
        ],
      }),
    },
    {
      id: 'extended',
      kind: 'other',
      label: 'An extension recorded',
      render: row(EXTENDED),
    },
    {
      id: 'approver',
      kind: 'other',
      label: 'A named approver reads it',
      render: row(RUNS, { owner: false }),
    },
    {
      id: 'open',
      kind: 'other',
      label: 'The owner’s form, empty',
      render: row(RUNS, { act: OPEN }),
    },
    {
      id: 'open-extended',
      kind: 'other',
      label: 'The owner’s form, to correct one',
      render: row(EXTENDED, { act: OPEN }),
    },
    {
      id: 'needed',
      kind: 'other',
      label: 'Saved with no last day',
      render: row(RUNS, { act: [...OPEN, REASON, SAVE] }),
    },
    {
      id: 'refused-field',
      kind: 'other',
      label: 'Refused at a field: a mistyped year',
      render: row(EXTENDED, {
        a: {
          setApprovalSettings: refused(400, 'VALIDATION_ERROR', 'year', {
            field: 'vatCutExtensions.cuts[0].through',
          }),
        },
        act: [...OPEN, ['#vat-cut-through-0', '2072-06-30'], REASON, SAVE],
      }),
    },
    {
      id: 'long',
      kind: 'long',
      label: '48 items with long names',
      render: row(LONG),
    },
    {
      id: 'long-open',
      kind: 'other',
      label: 'Show all: every one of the 48',
      render: row(LONG, { act: ['[data-test=vat-cut-toggle-items]'] }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving',
      render: row(EXTENDED, {
        a: { setApprovalSettings: WAITING },
        act: [...OPEN, ['#vat-cut-through-0', '2027-12-31'], REASON, SAVE],
      }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: row(EXTENDED, {
        a: { setApprovalSettings: refused(0, 'NETWORK', 'offline') },
        act: [...OPEN, ['#vat-cut-through-0', '2027-12-31'], REASON, SAVE],
      }),
    },
  ],
  notApplicable: {
    disabled: 'Save and Cancel are off only while saving (the loading state).',
  },
});
