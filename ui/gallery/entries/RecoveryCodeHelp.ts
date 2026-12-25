import { h } from 'vue';
import RecoveryCodeHelp from '../../src/components/RecoveryCodeHelp.vue';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

const at = (id: string, lang?: 'vi') => () =>
  as({ ...SIGNED_IN.owner, lang, device: true }, () =>
    h(RecoveryCodeHelp, { id })
  );

export default defineEntry({
  id: 'recovery-code-help',
  title: 'Approvals: under a field for the recovery code',
  group: 'Document',
  source: 'RecoveryCodeHelp.vue',
  about:
    'Under each field where a recovery code is typed: what the code opens, in normal text, then when to type it, as help. The field names it in aria-describedby.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'What the code opens, and when to type it',
      render: at('gallery-code-help'),
    },
    {
      id: 'vi',
      kind: 'long',
      label: 'In Vietnamese',
      alone: true,
      render: at('gallery-code-help-vi', 'vi'),
    },
  ],
  notApplicable: {
    focus: 'It has no control; the field above it has its own entry.',
    disabled: 'Nothing in it can be used or not.',
    error: 'A refused code is said by the page, in an Alert.',
    loading: 'It shows fixed words.',
  },
});
