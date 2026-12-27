import { h } from 'vue';
import PasswordField from '../../src/components/PasswordField.vue';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

const field =
  (
    id: string,
    props: { modelValue?: string; help?: string; error?: string } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.owner, signedOut: true }, () =>
      h(PasswordField, {
        id: `gallery-${id}`,
        label: 'Password',
        autocomplete: 'current-password',
        modelValue: '',
        ...props,
      })
    );

export default defineEntry({
  id: 'password-field',
  title: 'A password, with Show',
  group: 'Setup',
  source: 'PasswordField.vue',
  about:
    'One password (issue 414), typed or pasted, or filled by the browser’s password manager. Show makes it readable, for a phone’s keyboard.',
  states: [
    { id: 'default', kind: 'default', label: 'Empty', render: field('empty') },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Being typed',
      render: field('focus', { modelValue: 'four quiet boats' }),
      focus: '#gallery-focus',
    },
    {
      id: 'error',
      kind: 'error',
      label: 'Too short',
      render: field('error', {
        modelValue: 'boats',
        help: 'Type it only in your own browser, never in one that an agent drives.',
        error: 'At least 12 characters.',
      }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Long help',
      render: field('long', { help: `${LONG_WORD} ${LONG_WORD}` }),
    },
  ],
  notApplicable: {
    disabled: 'A password field is never shown where it can’t be used.',
    loading: 'It loads nothing; the form’s button shows the wait.',
  },
});
