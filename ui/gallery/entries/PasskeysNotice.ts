import { h } from 'vue';
import PasskeysNotice from '../../src/components/PasskeysNotice.vue';
import type { PasskeysPageView } from '../../src/lib/device';
import { as, SIGNED_IN } from '../as';
import { answered } from '../sampleApi';
import { passkey, passkeysView } from '../sample/passkeys';
import { defineEntry } from '../types';

const at = (more: Partial<PasskeysPageView>, lang?: 'vi') => () =>
  as({ ...SIGNED_IN.owner, lang }, () =>
    answered({ passkeys: passkeysView(more) }, () => h(PasskeysNotice))
  );
const down = (why: string) => ({
  ...{ host: '', port: null, problem: why, why },
  ...{ certificate: null, fingerprint: null },
});
const NEW = {
  passkeys: [passkey({ addedAt: new Date().toISOString() })],
};

export default defineEntry({
  id: 'passkeys-notice',
  title: 'Home: what the owner should know of the passkeys',
  group: 'Document',
  source: 'PasskeysNotice.vue',
  about:
    'On the owner’s Home, only when there is something: the approval pages are down, a passkey was added lately, a change waits, or something is wrong with the passkeys.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A passkey was added in the last 30 days',
      render: at(NEW),
    },
    {
      id: 'port-taken',
      kind: 'error',
      label: 'Another program holds the approval port',
      render: at({ listener: down('PORT_TAKEN') }),
    },
    {
      id: 'down',
      kind: 'other',
      label: 'The approval pages can’t be used',
      render: at({ listener: down('NO_LIST') }),
    },
    {
      id: 'off',
      kind: 'other',
      label: 'The approval pages are turned off, though passkeys are in use',
      render: at({ listener: null }),
    },
    {
      id: 'no-code',
      kind: 'other',
      label: 'No recovery code works',
      render: at({ code: null }),
    },
    {
      id: 'only-one',
      kind: 'other',
      label: 'One passkey, and a recovery code that was used',
      render: at({
        passkeys: [passkey()],
        code: { endsAt: '2026-12-26T08:00:00.000Z' },
      }),
    },
    {
      id: 'vi',
      kind: 'long',
      label: 'Several at once, in Vietnamese',
      alone: true,
      render: at(
        { ...NEW, code: null, sameElsewhere: true, listener: down('NO_LIST') },
        'vi'
      ),
    },
  ],
  notApplicable: {
    focus: 'Its only control is a link.',
    disabled: 'It has no control to switch off.',
    loading: 'It shows only what is there: nothing until then.',
  },
});
