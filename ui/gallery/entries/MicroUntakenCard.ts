import { h } from 'vue';
import MicroUntakenCard from '../../src/components/MicroUntakenCard.vue';
import type { MicroUntaken } from '../../src/lib/microOwner';
import { defineEntry } from '../types';
import {
  UNTAKEN,
  UNTAKEN_LONG,
  UNTAKEN_NONE,
  UNTAKEN_OPTIONAL,
} from '../sample/microOwner';

const card = (untaken: MicroUntaken, busy = false) =>
  h(MicroUntakenCard, { untaken, currency: 'VND', busy });

export default defineEntry({
  id: 'micro-untaken-card',
  title: 'Entries in none of the required books',
  group: 'Statements',
  source: 'MicroUntakenCard.vue',
  about:
    'A micro-enterprise’s entries that no book its tax group requires takes (issue 116), under its list of books: how many, that this is usual, how many each optional book would hold with its link, then the entries in no Circular 58 book. For an approver; a viewer isn’t shown it.',
  notApplicable: {
    disabled: 'Read-only: links and one button, never turned off.',
    error: 'The page’s StateBlock shows it.',
  },
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A year in group 1, with more entries to show',
      render: () => card(UNTAKEN),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on an optional book',
      focus: '[data-test=micro-untaken-book]',
      render: () => card(UNTAKEN),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'More entries on their way',
      render: () => card(UNTAKEN, true),
    },
    {
      id: 'optional',
      kind: 'other',
      label: 'One entry, and an optional book fits it',
      render: () => card(UNTAKEN_OPTIONAL),
    },
    {
      id: 'none',
      kind: 'other',
      label: 'Every entry is in a required book',
      render: () => card(UNTAKEN_NONE),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long document name, party and amount',
      render: () => card(UNTAKEN_LONG),
    },
  ],
});
