import { h } from 'vue';
import type { RulesToConfirmView } from '../../../agent-tools/ruleViewTypes';
import OlderCompanyFile from '../../src/components/OlderCompanyFile.vue';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { OLDER_FILE } from '../sample/rules';
import { answered, WAITING } from '../sampleApi';
import { defineEntry } from '../types';

/** Issue 360: go on with an older company file, or put the right one back. */
const older =
  (
    over: Partial<RulesToConfirmView> = {},
    {
      lang,
      owner = 'Sample Owner',
    }: { lang?: 'vi' | 'pl'; owner?: string } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang }, () =>
      answered({ goOnWithOlderFile: WAITING }, () =>
        h(OlderCompanyFile, {
          toConfirm: { ...OLDER_FILE, ...over },
          ownerName: owner,
        })
      )
    );

export default defineEntry({
  id: 'older-company-file',
  title: 'Approval rules: an older company file',
  group: 'Setup',
  source: 'OlderCompanyFile.vue',
  about:
    'Shown in place of the rules when the company file has none and the copy beside it shows passkeys that the file lacks (issue 360). It says since when, that the right file should be put back if the owner didn’t put this one there, and what going on opens and doesn’t open. Going on takes a reason, which is recorded.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'The copy shows since when',
      render: older(),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The copy can’t be read',
      render: older({ passkeysSince: null }),
    },
    {
      id: 'passkey',
      kind: 'other',
      label: 'The file has another passkey of the owner: no way on here',
      render: older({ way: 'passkey' }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'The reason, focused',
      focus: '#older-file-reason',
      render: older(),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'An owner’s name with one unbroken word',
      render: older({}, { owner: LONG_WORD }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      render: older({}, { lang: 'vi' }),
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'In Polish',
      render: older({}, { lang: 'pl' }),
    },
  ],
  notApplicable: {
    disabled:
      'The button is never disabled: without a reason it says so and goes to it.',
    loading: 'The page has read the state before it shows this.',
  },
});
