import { h } from 'vue';
import HouseholdOwnerCard from '../../src/components/HouseholdOwnerCard.vue';
import type { OwnerMoneyCard } from '../../src/lib/householdOwner';
import { LONG_WORD } from '../demo';
import {
  asking,
  OWNER_ANSWERED,
  OWNER_ASKING,
  OWNER_MANY,
  OWNER_NONE,
  OWNER_RECORDED,
  ownerRow,
} from '../sample/householdOwner';
import { defineEntry } from '../types';

const card = (
  c: OwnerMoneyCard,
  more: { canAnswer?: boolean; busy?: boolean; failed?: string } = {}
) =>
  h(HouseholdOwnerCard, {
    card: c,
    canAnswer: true,
    isOwner: true,
    ...more,
  });

export default defineEntry({
  id: 'household-owner-card',
  title: 'Household owner’s money card',
  group: 'Statements',
  source: 'HouseholdOwnerCard.vue',
  about:
    'A household owner’s own money for the year (issue 138): put in, taken out, and the entries booked as costs or sales to ask the owner about.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Three costs and one sale to answer',
      render: () => card(OWNER_ASKING),
    },
    {
      id: 'answered',
      kind: 'other',
      label: 'Answered: waiting for the agent, for approval, approved',
      render: () => card(OWNER_ANSWERED),
    },
    {
      id: 'many',
      kind: 'other',
      label: 'More than ten: Show all',
      render: () => card(OWNER_MANY),
    },
    {
      id: 'viewer',
      kind: 'disabled',
      label: 'A viewer reads the questions: no buttons',
      render: () => card(OWNER_ASKING, { canAnswer: false }),
    },
    {
      id: 'recorded',
      kind: 'other',
      label: 'Money recorded, nothing to ask',
      render: () => card(OWNER_RECORDED),
    },
    {
      id: 'empty',
      kind: 'other',
      label: 'Nothing recorded, nothing to ask',
      render: () => card(OWNER_NONE),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Being read again after an answer',
      render: () => card(OWNER_ASKING, { busy: true }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The figures couldn’t be read again',
      render: () =>
        card(OWNER_ASKING, { failed: 'The books are busy (synthetic).' }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long, unbroken description (it wraps)',
      render: () =>
        card(asking([ownerRow(9, `Chủ hộ ${LONG_WORD}`, '123456789012.00')])),
    },
  ],
  notApplicable: {
    focus: 'The buttons and links are Button and router-link: see theirs.',
  },
});
