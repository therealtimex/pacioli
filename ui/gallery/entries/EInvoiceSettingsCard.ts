import { h } from 'vue';
import EInvoiceSettingsCard from '../../src/components/EInvoiceSettingsCard.vue';
import type {
  EInvoicePreview,
  EInvoiceSettings,
} from '../../src/lib/einvoiceSettings';
import { as, savedLine, SIGNED_IN, steps } from '../as';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

/** The stored pair as the settings view gives it in 2026 (template 1, CTAA). */
const ON: EInvoiceSettings = {
  template: '1',
  series: 'CTAA',
  symbol: '1C26TAA',
  symbolYear: 2026,
  symbolIssues: [],
  einvoicing: 'on',
  seriesNote: null,
};
const OFF: EInvoiceSettings = { ...ON, einvoicing: 'off' };
const NONE: EInvoiceSettings = {
  template: null,
  series: null,
  symbol: null,
  symbolYear: null,
  symbolIssues: [],
  einvoicing: 'off',
  seriesNote: null,
};
/** The core's preview of template 2, series CTBB (nothing saved). */
const PREVIEW: EInvoicePreview = {
  template: '2',
  series: 'CTBB',
  seriesStoredAs: null,
  seriesRead: 'CTBB',
  symbol: '2C26TBB',
  symbolYear: 2026,
  symbolNext: null,
  symbolIssues: [],
  sameAsSaved: false,
  words: 'Invoices dated 2026 print 2C26TBB.',
};
const READ = {
  einvoicePreview: {
    settings: { requireSecondApprover: false, einvoicePreview: PREVIEW },
  },
};
const SAVED = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0031',
  einvoiceRequest: {
    ...ON,
    template: '2',
    series: 'CTBB',
    symbol: '2C26TBB',
    changed: true,
    words: 'The e-invoice template and series are recorded.',
    auditRecord: 'APA-0031',
  },
};
const OPEN = '[data-test=einv-settings-open]';
const PAIR: [string, string][] = [
  ['[data-test=einv-settings-template]', '2'],
  ['[data-test=einv-settings-series]', 'CTBB'],
];
const REASON: [string, string] = [
  '[data-test=einv-settings-reason]',
  'The provider issued a new series for 2026 (sample)',
];
const SAVE: (string | [string, string])[] = [
  OPEN,
  ...PAIR,
  REASON,
  '[data-test=einv-settings-save]',
];

const card =
  (
    a: Answers,
    o: {
      now?: EInvoiceSettings;
      owner?: boolean;
      act?: (string | [string, string])[];
      lang?: 'vi';
    } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang: o.lang }, () =>
      answered({ ...READ, ...a }, () =>
        steps(o.act ?? [], () =>
          savedLine((onSaved) =>
            h(EInvoiceSettingsCard, {
              settings: o.now ?? ON,
              owner: o.owner ?? true,
              onSaved,
            })
          )
        )
      )
    );

export default defineEntry({
  id: 'einvoice-settings-card',
  title: 'E-invoice template and series',
  group: 'Setup',
  source: 'EInvoiceSettingsCard.vue',
  about:
    'A Vietnamese company’s e-invoice template (mẫu số) and series (ký hiệu) in Settings: the stored pair, the symbol invoices print, and whether e-invoicing is on. Behind Change, the owner’s form: once a field changes, the core previews the pair as a save would store and print it (nothing is saved), and Save needs a reason. A refusal names its field. Here the preview and the save are answered from sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Template 1, series CTAA, e-invoicing on',
      render: card({ setApprovalSettings: SAVED }),
    },
    {
      id: 'off',
      kind: 'other',
      label: 'The pair stored, e-invoicing off',
      render: card({ setApprovalSettings: SAVED }, { now: OFF }),
    },
    {
      id: 'unset',
      kind: 'other',
      label: 'Not set yet',
      render: card({ setApprovalSettings: SAVED }, { now: NONE }),
    },
    {
      id: 'read',
      kind: 'other',
      label: 'Anyone but the owner: the pair, read only',
      render: card({ setApprovalSettings: SAVED }, { owner: false }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on Change',
      focus: OPEN,
      render: card({ setApprovalSettings: SAVED }),
    },
    {
      id: 'open',
      kind: 'other',
      label: 'The form open on the stored pair',
      render: card({ setApprovalSettings: SAVED }, { act: [OPEN] }),
    },
    {
      id: 'preview',
      kind: 'other',
      label: 'A new pair typed: the core’s preview under the series',
      render: card({ setApprovalSettings: SAVED }, { act: [OPEN, ...PAIR] }),
    },
    {
      id: 'reason',
      kind: 'other',
      label: 'Save with no reason: the reason is asked for',
      render: card(
        { setApprovalSettings: SAVED },
        { act: [OPEN, ...PAIR, '[data-test=einv-settings-save]'] }
      ),
    },
    {
      id: 'saved',
      kind: 'other',
      label: 'Saved: the form closes and says what invoices print',
      render: card({ setApprovalSettings: SAVED }, { act: SAVE }),
    },
    {
      id: 'refused',
      kind: 'other',
      label: 'Refused: the template, in the session’s words, at its field',
      render: card(
        {
          setApprovalSettings: refused(
            400,
            'VALIDATION_ERROR',
            'The template is not valid.',
            {
              reason: 'EINVOICE_TEMPLATE_INVALID',
              issues: ['EINVOICE_TEMPLATE_INVALID'],
            }
          ),
        },
        { act: SAVE }
      ),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving',
      render: card({ setApprovalSettings: WAITING }, { act: SAVE }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: card(
        { setApprovalSettings: refused(0, 'NETWORK', 'offline') },
        { act: SAVE }
      ),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese, the form open',
      alone: true,
      render: card(
        { setApprovalSettings: SAVED },
        { act: [OPEN, ...PAIR], lang: 'vi' }
      ),
    },
  ],
  notApplicable: {
    disabled:
      'Only the owner gets Change; anyone else reads the pair (the read state). Nothing in it is turned off.',
  },
});
