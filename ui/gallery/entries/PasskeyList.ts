import { h } from 'vue';
import Button from '../../src/components/ui/Button.vue';
import PasskeyList from '../../src/components/PasskeyList.vue';
import type { PasskeyShown } from '../../src/lib/device';
import { as, SIGNED_IN } from '../as';
import { passkey, PASSKEYS } from '../sample/passkeys';
import { defineEntry } from '../types';

const at =
  (passkeys: PasskeyShown[], revokes = false, lang?: 'vi') =>
  () =>
    as({ ...SIGNED_IN.owner, lang }, () =>
      h(
        PasskeyList,
        { passkeys },
        revokes
          ? {
              action: () =>
                h(Button, { size: 'sm', variant: 'outline' }, () => 'Revoke'),
            }
          : {}
      )
    );

export default defineEntry({
  id: 'passkey-list',
  title: 'Approvals: the passkeys',
  group: 'Document',
  source: 'PasskeyList.vue',
  about:
    'A company’s passkeys, each with its device, whose it is and when it was added. Whoever misses their own, or finds one that nobody knows, is told what to do.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Two that count and one revoked',
      render: at(PASSKEYS),
    },
    {
      id: 'revoke',
      kind: 'other',
      label: 'On the owner’s own device: with Revoke',
      render: at(PASSKEYS.slice(0, 2), true),
    },
    { id: 'none', kind: 'other', label: 'None yet', render: at([]) },
    {
      id: 'long',
      kind: 'long',
      label: 'A long name, and one that doesn’t count',
      render: at([
        passkey({
          deviceName: 'The telephone that stays in the office in Hai Phong',
          counts: false,
        }),
      ]),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      alone: true,
      render: at(PASSKEYS, false, 'vi'),
    },
  ],
  notApplicable: {
    focus: 'It has no control of its own.',
    disabled: 'It has no control of its own.',
    loading: 'The page loads it, and shows that.',
    error: 'The page says what is wrong with the passkeys.',
  },
});
