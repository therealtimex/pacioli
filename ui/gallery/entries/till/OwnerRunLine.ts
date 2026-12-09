import { h } from 'vue';
import OwnerRunLine from '../../../src/components/till/OwnerRunLine.vue';
import { as, SIGNED_IN } from '../../as';
import type { SampleSession } from '../../as';
import { defineEntry } from '../../types';

/**
 * "Got it" stores a flag per company in this browser, as at the till
 * (lib/ownerRunSeen.ts). The gallery keeps no storage of its own, so the
 * line is drawn for a company id new on each visit: a flag set on an
 * earlier visit never hides it.
 */
const VISIT = `sample-${Date.now().toString(36)}`;
const line = (who: SampleSession) =>
  as({ ...who, companyId: VISIT }, () => h(OwnerRunLine));

export default defineEntry({
  id: 'till-owner-run',
  title: 'The owner at the till',
  group: 'Till',
  source: 'till/OwnerRunLine.vue',
  about:
    'When the owner, not a cashier, runs the till: said above it, since its sales are then the owner’s (#65). Shown once per company on a device (#97), with “Add a cashier” (the owner’s) and “Got it”, which hides it and moves to the scan field. A named approver’s till says whose sign-in it is (#95).',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'The owner at the till',
      alone: true,
      render: () => line(SIGNED_IN.owner),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on Got it',
      alone: true,
      focus: '[data-test="till-owner-dismiss"]',
      render: () => line(SIGNED_IN.owner),
    },
    {
      id: 'named-approver',
      kind: 'other',
      label: 'A named approver at the till: signed in as them',
      alone: true,
      render: () => line(SIGNED_IN.namedApprover),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Polish',
      alone: true,
      render: () => line({ ...SIGNED_IN.owner, lang: 'pl' }),
    },
  ],
  notApplicable: {
    disabled: 'a notice with a link and a button, never turned off',
    loading: 'shown with the till',
    error: 'a warning, not an error',
  },
});
