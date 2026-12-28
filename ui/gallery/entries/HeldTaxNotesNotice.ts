import { h } from 'vue';
import HeldTaxNotesNotice from '../../src/components/HeldTaxNotesNotice.vue';
import type { HeldTaxNotes } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { CANT_TELL, HELD_TAX_MANY, MOVES_BACK } from '../sample/heldTaxNotes';
import { defineEntry } from '../types';

const show = (heldTaxNotes: HeldTaxNotes, lang?: 'vi' | 'pl') => () =>
  as({ ...SIGNED_IN.vnOwner, lang }, () =>
    h(HeldTaxNotesNotice, { documents: [{ heldTaxNotes }] })
  );

export default defineEntry({
  id: 'held-tax-notes-notice',
  title: 'A payment that moves tax back, or whose tax Pacioli can’t tell',
  group: 'Document',
  source: 'HeldTaxNotesNotice.vue',
  about:
    'A tax waits in one account until the invoice is paid (issue 420). Earlier payments moved too much of it, so this one moves tax back; or an old payment settled several invoices together and doesn’t say how much it moved for which. Above the decision on an approval or a batch, and on the draft’s own page. It never refuses.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Tax that comes back',
      render: show(MOVES_BACK),
    },
    {
      id: 'unknown',
      kind: 'long',
      label: 'How much still waits isn’t known',
      render: show(CANT_TELL),
    },
    {
      id: 'batch',
      kind: 'long',
      label: 'Eight documents of a batch',
      render: () =>
        as(SIGNED_IN.vnOwner, () =>
          h(HeldTaxNotesNotice, { documents: HELD_TAX_MANY })
        ),
    },
    {
      id: 'vi',
      kind: 'long',
      label: 'Tax that comes back, in Vietnamese',
      render: show(MOVES_BACK, 'vi'),
    },
    {
      id: 'pl',
      kind: 'long',
      label: 'Tax that comes back, in Polish',
      render: show(MOVES_BACK, 'pl'),
    },
  ],
  notApplicable: {
    focus: 'Its links and button have the app’s own focus ring.',
    disabled: 'Nothing in it can be disabled.',
    loading: 'It comes with its page, never on its own.',
    error: 'It comes with its page, never on its own.',
  },
});
