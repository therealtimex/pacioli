import { h } from 'vue';
import RestrictionForm from '../../src/components/RestrictionForm.vue';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';
import { GRANT } from './RestrictionCard';

const form = (extra: Record<string, unknown> = {}) =>
  h(RestrictionForm, {
    // The gallery has no server: a save answers as the core would.
    send: async () => ({ changed: true }),
    ...extra,
  });

export default defineEntry({
  id: 'restriction-form',
  title: 'Add or change a donor restriction',
  group: 'Statements',
  source: 'RestrictionForm.vue',
  about:
    'The owner adds a donor restriction (#90) or changes one: purpose, release day, donor, long-lived assets, retired. Owner only; recorded; posts nothing. Name and kind stay once saved.',
  states: [
    { id: 'default', kind: 'default', label: 'New', render: () => form() },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on the name',
      focus: 'input[data-test=restriction-form-name]',
      render: () => form(),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The name taken',
      render: () =>
        form({
          initialIssue: {
            field: 'name',
            key: 'restrictions.form.refusal.taken',
            params: { name: GRANT.name },
          },
        }),
    },
    {
      id: 'edit',
      kind: 'default',
      label: 'Changing a restriction',
      render: () => form({ restriction: GRANT }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long restriction name',
      render: () =>
        form({ restriction: { ...GRANT, name: `${LONG_WORD} ${LONG_WORD}` } }),
    },
  ],
  notApplicable: {
    disabled: 'shown to the owner only; others never see it',
    loading:
      'while saving, its fields are disabled and Save shows Saving…, too brief to show',
  },
});
