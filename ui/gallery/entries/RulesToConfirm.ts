import { h } from 'vue';
import type { RulesToConfirmView } from '../../../agent-tools/ruleViewTypes';
import RulesToConfirm from '../../src/components/RulesToConfirm.vue';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { TO_CONFIRM } from '../sample/rules';
import { answered, WAITING } from '../sampleApi';
import { defineEntry } from '../types';

/** Issue 359: the owner chooses which rules apply. */
const choose =
  (over: Partial<RulesToConfirmView> = {}, lang?: 'vi' | 'pl') =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang }, () =>
      answered({ confirmApprovalRules: WAITING }, () =>
        h(RulesToConfirm, {
          toConfirm: { ...TO_CONFIRM, ...over },
          ownerName: 'Sample Owner',
          currency: 'VND',
        })
      )
    );
const FILE_ONLY = {
  lastRan: null,
  offered: TO_CONFIRM.offered.slice(0, 1),
};

export default defineEntry({
  id: 'rules-to-confirm',
  title: 'Approval rules: which ones apply',
  group: 'Setup',
  source: 'RulesToConfirm.vue',
  about:
    'Shown in place of the rules when Pacioli can’t trust them (issue 359): why, that nothing is approved or posted until the owner chooses, and the versions to choose from, side by side: where each comes from, who set it, whether today’s key signed it, whom it names. Also the choice to start without rules, whose sign-ins the choice ends, and a reason, which is recorded.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'An older company file may have been put back',
      render: choose(),
    },
    {
      id: 'cannot-check',
      kind: 'other',
      label: 'The approver key was replaced',
      render: choose({ ...FILE_ONLY, why: 'cannot_check' }),
    },
    {
      id: 'changed',
      kind: 'other',
      label: 'Changed outside Pacioli; more versions than are shown',
      render: choose({ ...FILE_ONLY, why: 'changed', more: 4 }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'A newer Pacioli set them: nothing to choose here',
      render: choose({ why: 'unknown_rule', way: 'update' }),
    },
    {
      id: 'newest-file',
      kind: 'other',
      label: 'An older file without passkeys: nobody can confirm',
      render: choose({ way: 'newestFile' }),
    },
    {
      id: 'passkeys',
      kind: 'other',
      label: 'The passkeys that signed them are damaged',
      render: choose({ why: 'passkeys_damaged', way: 'passkeys' }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'The first version, focused',
      focus: '#rules-choice-0',
      render: choose(),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A name with one unbroken word',
      render: choose({ endsSignIns: [{ id: 'APC-0001', name: LONG_WORD }] }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      render: choose({}, 'vi'),
    },
    { id: 'pl', kind: 'other', label: 'In Polish', render: choose({}, 'pl') },
  ],
  notApplicable: {
    disabled:
      'Every version can be chosen; when none can be, there is no choice to show (the error state).',
    loading: 'The page has the versions before it shows them.',
  },
});
