import { h } from 'vue';
import type { VNodeChild } from 'vue';
import LapsedNote from '../../src/components/LapsedNote.vue';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { LAPSE, LAPSE_REVOKED, REFUSALS } from '../sample/approvals';
import { defineEntry } from '../types';

type Props = InstanceType<typeof LapsedNote>['$props'];
/** The Vietnamese sample company's approval, as its owner sees it. */
const vn = (p: Props, lang?: 'vi') => (): VNodeChild =>
  as({ ...SIGNED_IN.vnOwner, lang }, () => h(LapsedNote, p));

export default defineEntry({
  id: 'lapsed-note',
  title: 'Approvals: lapsed',
  group: 'Document',
  source: 'LapsedNote.vue',
  about:
    'An approval or batch whose draft was discarded after a refused submit has lapsed: it posts nothing, its decision and signature stay as they were. Said as one reason in the page’s stop (ApprovalStop, which gives the box and the tone), with the refused submits it followed (a known reason in words, the server’s own words folded). A batch lapses whole.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Discarded by the agent after two refused submits',
      render: vn({ lapsed: LAPSE, refusals: REFUSALS }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on “The server’s words”',
      focus: '[data-test=lapsed] summary',
      render: vn({ lapsed: LAPSE, refusals: REFUSALS }),
    },
    {
      id: 'batch',
      kind: 'other',
      label: 'A batch: it lapses whole',
      render: vn({
        lapsed: { ...LAPSE, by: null },
        refusals: REFUSALS.slice(0, 1),
        batch: true,
      }),
    },
    {
      id: 'revoked',
      kind: 'other',
      label:
        'A named approver’s sign-in revoked before it posted: the record’s words',
      render: vn({ lapsed: LAPSE_REVOKED }),
    },
    {
      id: 'key-replaced',
      kind: 'other',
      label:
        'With a named approver’s sign-in from before the approver key was replaced',
      render: vn({
        lapsed: {
          ...LAPSE_REVOKED,
          code: 'APPROVER_SIGN_IN_UNVERIFIED',
          keyReplacedAt: '2026-12-12T14:05:00.000Z',
        },
        again: 'agent',
      }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A refusal whose server words hold one unbroken word',
      render: vn({
        lapsed: LAPSE,
        refusals: [
          {
            ...REFUSALS[1],
            message: `The bank line FT26345 is already matched to ${LONG_WORD}.`,
          },
        ],
      }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      alone: true,
      render: vn({ lapsed: LAPSE, refusals: REFUSALS }, 'vi'),
    },
  ],
  notApplicable: {
    disabled: 'Words only: nothing to act on but the server’s words.',
    loading: 'Shown with the approval, never on its own.',
    error: 'It is itself the stop notice.',
  },
});
