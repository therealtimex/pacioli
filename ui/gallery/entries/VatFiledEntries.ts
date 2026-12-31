import { h } from 'vue';
import VatFiledEntries from '../../src/components/VatFiledEntries.vue';
import type { VatFiledPage } from '../../src/lib/vatFiled';
import { as, SIGNED_IN, steps } from '../as';
import { FILED_ENTRIES, FILED_ENTRIES_SAID } from '../sample/vatFiled';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

const SAVED = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0011',
};
const OPEN = ['[data-test=vat-filed-entry-open]'];
const NEVER = [...OPEN, '[data-test=vat-filed-entry-say-never]'];
const FILLED: (string | [string, string])[] = [
  ...OPEN,
  '[data-test=vat-filed-entry-say-checked]',
  ['[data-test=vat-filed-entry-why]', 'Compared with the filed return.'],
];
const SAVE = [...FILLED, '[data-test=vat-filed-entry-save]'];
const view =
  (
    page: VatFiledPage,
    o: {
      act?: (string | [string, string])[];
      lang?: 'vi';
      api?: Answers;
      owner?: boolean;
    } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang: o.lang }, () =>
      answered(o.api ?? { setApprovalSettings: SAVED }, () =>
        steps(o.act ?? [], () =>
          h(VatFiledEntries, { page, owner: o.owner ?? true })
        )
      )
    );

export default defineEntry({
  id: 'vat-filed-entries',
  title: 'VAT return: a journal entry that needs nothing more',
  group: 'Statements',
  source: 'VatFiledEntries.vue',
  about:
    'Vietnam, books in another currency (issue 470): Pacioli asks about a journal entry whose VND rate changed after its return was recorded, or that was cancelled. The owner answers that nothing more is needed, and can take it back.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Two entries, not answered',
      render: view(FILED_ENTRIES),
    },
    {
      id: 'form',
      kind: 'other',
      label: 'The owner opens the form',
      render: view(FILED_ENTRIES, { act: OPEN }),
    },
    {
      id: 'never',
      kind: 'other',
      label: 'Never included: the second statement is asked too',
      render: view(FILED_ENTRIES, { act: NEVER }),
    },
    {
      id: 'filled',
      kind: 'other',
      label: 'Filled in',
      render: view(FILED_ENTRIES, { act: FILLED }),
    },
    {
      id: 'said',
      kind: 'other',
      label: 'Answered',
      render: view(FILED_ENTRIES_SAID),
    },
    {
      id: 'missing',
      kind: 'other',
      label: 'Saved too early',
      render: view(FILED_ENTRIES, {
        act: [...OPEN, '[data-test=vat-filed-entry-save]'],
      }),
    },
    {
      id: 'unconfirmed',
      kind: 'other',
      label: 'Never included, and the second statement not confirmed',
      render: view(FILED_ENTRIES, {
        act: [
          ...NEVER,
          ['[data-test=vat-filed-entry-why]', 'Compared with the return.'],
          '[data-test=vat-filed-entry-save]',
        ],
      }),
    },
    {
      id: 'reader',
      kind: 'disabled',
      label: 'Somebody who can’t record: no button',
      render: view(FILED_ENTRIES_SAID, { owner: false }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus',
      focus: '[data-test=vat-filed-entry-say-checked]',
      render: view(FILED_ENTRIES, { act: OPEN }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving',
      render: view(FILED_ENTRIES, {
        act: SAVE,
        api: { setApprovalSettings: WAITING },
      }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: view(FILED_ENTRIES, {
        act: SAVE,
        api: { setApprovalSettings: refused(0, 'NETWORK', 'offline') },
      }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese',
      alone: true,
      render: view(FILED_ENTRIES, {
        lang: 'vi',
        act: [...NEVER, '[data-test=vat-filed-entry-save]'],
      }),
    },
  ],
});
