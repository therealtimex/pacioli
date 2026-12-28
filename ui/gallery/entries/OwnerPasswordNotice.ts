import { h } from 'vue';
import OwnerPasswordNotice from '../../src/components/OwnerPasswordNotice.vue';
import { as, SIGNED_IN } from '../as';
import { ACCOUNT } from '../sample/ownerAccount';
import { answered } from '../sampleApi';
import { defineEntry } from '../types';

const at = (lang?: 'vi') => () =>
  as({ ...SIGNED_IN.owner, lang }, () =>
    answered({ ownerAccount: ACCOUNT.none }, () => h(OwnerPasswordNotice))
  );

export default defineEntry({
  id: 'owner-password-notice',
  title: 'Home: make your own password',
  group: 'Setup',
  source: 'OwnerPasswordNotice.vue',
  about:
    'Issue 414: for the owner who signed in with the approver key and has no password yet. It leads to the form, and is gone once there is a password.',
  states: [
    { id: 'default', kind: 'default', label: 'No password yet', render: at() },
    {
      id: 'focus',
      kind: 'focus',
      label: 'The button',
      render: at(),
      focus: '[data-test=home-make-password-open]',
    },
    { id: 'long', kind: 'long', label: 'In Vietnamese', render: at('vi') },
  ],
  notApplicable: {
    disabled: 'The button can always be pressed.',
    loading: 'Nothing is shown before it is read.',
    error: 'A read that fails says nothing here; the Sign-ins page says it.',
  },
});
