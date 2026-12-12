import { h } from 'vue';
import CoopChecks from '../../src/components/CoopChecks.vue';
import {
  CHECKS_CONTRIBUTION,
  CHECKS_DISPOSAL,
  CHECKS_RETURN,
} from '../sample/cooperative';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

export default defineEntry({
  id: 'coop-checks',
  title: 'Cooperative checks',
  group: 'Document',
  source: 'CoopChecks.vue',
  about:
    'task k113 (issue 113 C7): on the approval page of a cooperative’s members’ capital entry or an indivisible asset’s disposal, under the ledger rows, the checks made when it was asked for: Art. 74’s caps, Art. 90 on a return, a transfer, the General Meeting for a disposal. They stop nothing and are not signed.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label:
        'A contribution above the cap; associates within; foreign not checked',
      render: () =>
        h(CoopChecks, { checks: CHECKS_CONTRIBUTION, currency: 'VND' }),
    },
    {
      id: 'fold',
      kind: 'other',
      label: 'A return in a large cooperative: four members within, folded',
      render: () =>
        h(CoopChecks, {
          checks: [
            ...['An', 'Bình', 'Cường', 'Dung'].map((n) => ({
              check: 'memberCap',
              status: 'clear',
              words: 'The tool’s words.',
              details: {
                party: `Thành viên ${n}`,
                named: 1,
                percent: '20%',
                limitPercent: 30,
              },
            })),
            ...CHECKS_RETURN.slice(1),
          ],
          currency: 'VND',
        }),
    },
    {
      id: 'return',
      kind: 'other',
      label: 'A return: the member still owes and is owed',
      render: () => h(CoopChecks, { checks: CHECKS_RETURN, currency: 'VND' }),
    },
    {
      id: 'transfer',
      kind: 'other',
      label: 'A transfer between members',
      render: () =>
        h(CoopChecks, {
          checks: [
            {
              check: 'transferRule',
              status: 'listed',
              words: 'The tool’s words.',
              details: { from: 'Nguyễn Văn An', to: 'Trần Thị Bình' },
            },
          ],
          currency: 'VND',
        }),
    },
    {
      id: 'disposal',
      kind: 'other',
      label: 'An indivisible asset sold, the proceeds not in the fund',
      render: () => h(CoopChecks, { checks: CHECKS_DISPOSAL, currency: 'VND' }),
    },
    {
      id: 'unknown-check',
      kind: 'other',
      label: 'A shape this page doesn’t know: the tool’s own words',
      render: () =>
        h(CoopChecks, {
          checks: [
            {
              check: 'memberCap',
              status: 'listed',
              words:
                'A check the page has no figures for shows the tool’s words as they are.',
              details: {},
            },
          ],
          currency: 'VND',
        }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long member name, large figures',
      render: () =>
        h(CoopChecks, {
          checks: [
            {
              ...CHECKS_RETURN[1],
              details: {
                party: LONG_WORD,
                date: '2026-06-30',
                receivable: '123456789012.00',
                payable: '98765432109.00',
              },
            },
          ],
          currency: 'VND',
        }),
    },
  ],
  notApplicable: {
    focus: 'Words only: nothing to focus or act on.',
    disabled: 'Nothing to act on.',
    loading: 'Shown with the approval’s data, never on its own.',
    error: 'The page shows its own errors.',
  },
});
