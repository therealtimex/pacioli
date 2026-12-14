import { h } from 'vue';
import EInvoiceRow from '../../src/components/EInvoiceRow.vue';
import SettingsGroup from '../../src/components/ui/SettingsGroup.vue';
import type {
  EInvoicePreview,
  EInvoiceSettings,
} from '../../src/lib/einvoiceSettings';
import { as, SIGNED_IN, steps } from '../as';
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
const OPEN = '#einv-settings-change';
const SAVE_BUTTON = '[data-row=einvoice] [data-test=setting-save]';
const PAIR: [string, string][] = [
  ['[data-test=einv-settings-template]', '2'],
  ['[data-test=einv-settings-series]', 'CTBB'],
];
const REASON: [string, string] = [
  '#einv-settings-reason',
  'The provider issued a new series for 2026 (sample)',
];
const SAVE: (string | [string, string])[] = [
  OPEN,
  ...PAIR,
  REASON,
  SAVE_BUTTON,
];

const row =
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
          h(
            SettingsGroup,
            { idBase: 'gallery-selling', title: 'Selling' },
            () =>
              h(EInvoiceRow, {
                settings: o.now ?? ON,
                owner: o.owner ?? true,
                reload: () => Promise.resolve(true),
              })
          )
        )
      )
    );

export default defineEntry({
  id: 'einvoice-row',
  title: 'Settings: e-invoice template and series',
  group: 'Setup',
  source: 'EInvoiceRow.vue',
  about:
    'A change row of Settings’ Selling group (issue 142; it was the e-invoice card): a Vietnamese company’s e-invoice template (mẫu số) and series (ký hiệu). Its value is the stored pair, the symbol invoices print, and whether e-invoicing is on. Change opens the two fields: once one changes, the core previews the pair as a save would store and print it (nothing is saved), and Save needs the row’s reason. A refusal names its field. Here the preview and the save are answered from sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Template 1, series CTAA, e-invoicing on',
      render: row({ setApprovalSettings: SAVED }),
    },
    {
      id: 'off',
      kind: 'other',
      label: 'The pair stored, e-invoicing off',
      render: row({ setApprovalSettings: SAVED }, { now: OFF }),
    },
    {
      id: 'unset',
      kind: 'other',
      label: 'Not set yet',
      render: row({ setApprovalSettings: SAVED }, { now: NONE }),
    },
    {
      id: 'read',
      kind: 'other',
      label: 'Anyone but the owner: the pair, read only',
      render: row({ setApprovalSettings: SAVED }, { owner: false }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on Change',
      focus: OPEN,
      render: row({ setApprovalSettings: SAVED }),
    },
    {
      id: 'open',
      kind: 'other',
      label: 'Open on the stored pair, focus on the template',
      render: row({ setApprovalSettings: SAVED }, { act: [OPEN] }),
    },
    {
      id: 'preview',
      kind: 'other',
      label: 'A new pair typed: the core’s preview under the series',
      render: row({ setApprovalSettings: SAVED }, { act: [OPEN, ...PAIR] }),
    },
    {
      id: 'reason',
      kind: 'other',
      label: 'Save with no reason: the reason is asked for',
      render: row(
        { setApprovalSettings: SAVED },
        { act: [OPEN, ...PAIR, SAVE_BUTTON] }
      ),
    },
    {
      id: 'saved',
      kind: 'other',
      label: 'Saved: the row closes and says what invoices print',
      render: row({ setApprovalSettings: SAVED }, { act: SAVE }),
    },
    {
      id: 'refused',
      kind: 'other',
      label: 'Refused: the template, in the session’s words, at its field',
      render: row(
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
      label: 'Saving: Save waits',
      render: row({ setApprovalSettings: WAITING }, { act: SAVE }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: row(
        { setApprovalSettings: refused(0, 'NETWORK', 'offline') },
        { act: SAVE }
      ),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese, the form open',
      alone: true,
      render: row(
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
