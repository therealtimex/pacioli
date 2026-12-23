import { h } from 'vue';
import InputVatChangeNote from '../../src/components/InputVatChangeNote.vue';
import VatMethodRow from '../../src/components/VatMethodRow.vue';
import type { InputVatChange, VatMethodSettings } from '../../src/lib/api';
import { as, SIGNED_IN, steps } from '../as';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

/** Issue 287: a Vietnamese company's VAT method. Made-up figures. */
const NOT_SAVED: VatMethodSettings = {
  asOf: '2026-12-22',
  earliestFrom: '2026-01-01',
  method: null,
  effectiveFrom: null,
};
const DEDUCTION: VatMethodSettings = {
  ...NOT_SAVED,
  method: 'deduction',
  effectiveFrom: '2026-01-01',
};
const DIRECT: VatMethodSettings = {
  ...DEDUCTION,
  method: 'direct',
  effectiveFrom: '2026-10-01',
};
const settings = { requireSecondApprover: false };
const PREVIEW = {
  settings: {
    ...settings,
    vatMethodPreview: {
      method: 'direct' as const,
      effectiveFrom: '2026-01-01',
      months: ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11'],
      purchases: { count: 14, vat: '3400000.00' },
    },
  },
};
const SAVED = { settings, changed: true, actionId: 'APA-0287' };
const OPEN = ['#vat-method-change'];
const PICK = '#vat-method-edit input[value=direct]';
const SAVE = '[data-row=vat-method] [data-test=setting-save]';

const row =
  (
    value: VatMethodSettings,
    o: {
      owner?: boolean;
      a?: Answers;
      act?: (string | [string, string])[];
      change?: InputVatChange;
      lang?: 'vi' | 'pl';
    } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang: o.lang }, () =>
      answered(
        { vatMethodPreview: PREVIEW, setApprovalSettings: SAVED, ...o.a },
        () =>
          steps(o.act ?? [], () =>
            h(
              VatMethodRow,
              {
                value,
                owner: o.owner ?? true,
                reload: () => Promise.resolve(true),
              },
              o.change
                ? {
                    after: () =>
                      h(InputVatChangeNote, {
                        change: o.change as InputVatChange,
                      }),
                  }
                : {}
            )
          )
      )
    );

export default defineEntry({
  id: 'vat-method-row',
  title: 'Settings: the VAT method',
  group: 'Setup',
  source: 'VatMethodRow.vue',
  about:
    'Settings’ Tax group, Vietnam (issue 287): whether the company deducts the VAT on its purchases. The first save is one choice, with no reason. A change asks for its day and a reason. Before a day in the past is saved, it names the months whose return changes and the posted purchases it affects. After a change, a line under the row says what is left on 1331, or that earlier purchases keep their VAT in the cost.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Not saved yet',
      render: row(NOT_SAVED),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Change, focused',
      render: row(NOT_SAVED),
      focus: '#vat-method-change',
    },
    {
      id: 'open',
      kind: 'other',
      label: 'The first choice: no reason is asked',
      render: row(NOT_SAVED, { act: OPEN }),
    },
    {
      id: 'preview',
      kind: 'other',
      label: 'Direct: what it changes, before it is saved',
      render: row(NOT_SAVED, { act: [...OPEN, PICK] }),
    },
    {
      id: 'needed',
      kind: 'other',
      label: 'Saved with nothing chosen',
      render: row(NOT_SAVED, { act: [...OPEN, SAVE] }),
    },
    { id: 'saved', kind: 'other', label: 'Saved', render: row(DEDUCTION) },
    {
      id: 'change',
      kind: 'other',
      label: 'A change, not from 1 January: with a reason',
      render: row(DEDUCTION, {
        act: [...OPEN, PICK, ['#vat-method-from', '2026-10-01']],
      }),
    },
    {
      id: 'left',
      kind: 'other',
      label: 'After stopping: what is left on 1331',
      render: row(DIRECT, {
        change: { left: { date: '2026-09-30', amount: '1250000.00' } },
      }),
    },
    {
      id: 'started',
      kind: 'other',
      label: 'After starting to deduct',
      render: row(DEDUCTION, { change: { startedOn: '2026-10-01' } }),
    },
    {
      id: 'reader',
      kind: 'other',
      label: 'Anyone else reads it',
      render: row(NOT_SAVED, { owner: false }),
    },
    {
      id: 'refused-field',
      kind: 'other',
      label: 'Refused at the day',
      render: row(NOT_SAVED, {
        a: {
          setApprovalSettings: refused(400, 'VALIDATION_ERROR', 'day', {
            field: 'vatMethod.effectiveFrom',
            earliestFrom: '2026-01-01',
          }),
        },
        act: [...OPEN, PICK, ['#vat-method-from', '2025-06-01'], SAVE],
      }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Polish, with what it changes',
      render: row(NOT_SAVED, { act: [...OPEN, PICK], lang: 'pl' }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'Vietnamese, with what it changes',
      render: row(NOT_SAVED, { act: [...OPEN, PICK], lang: 'vi' }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving',
      render: row(NOT_SAVED, {
        a: { setApprovalSettings: WAITING },
        act: [...OPEN, PICK, SAVE],
      }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: row(NOT_SAVED, {
        a: { setApprovalSettings: refused(0, 'NETWORK', 'offline') },
        act: [...OPEN, PICK, SAVE],
      }),
    },
  ],
  notApplicable: {
    disabled: 'Save and Cancel are off only while saving (the loading state).',
  },
});
