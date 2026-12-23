import { h } from 'vue';
import YearStartNotice from '../../src/components/YearStartNotice.vue';
import type { PeriodCloseCheck } from '../../src/lib/periodClose';
import { as, SIGNED_IN } from '../as';
import {
  YEAR_START_ASK,
  YEAR_START_EVENED,
  YEAR_START_LATER,
  YEAR_START_LOSS,
  YEAR_START_MISSING,
  YEAR_START_SINCE,
  YEAR_START_TWICE,
} from '../sample/yearStart';
import { defineEntry } from '../types';

const show =
  (check: PeriodCloseCheck, lang?: 'vi' | 'pl', lock: string | null = null) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang }, () =>
      h(YearStartNotice, { check, lock })
    );

export default defineEntry({
  id: 'year-start-notice',
  title: 'Last year’s result isn’t right on 4211',
  group: 'Document',
  source: 'YearStartNotice.vue',
  about:
    'Month end in Vietnam: last year’s result wasn’t moved from 4212 to 4211, or another amount was. It names the entries, the amount moved and the right one, and what to ask the agent for; the accountant comes first when that year’s statements are filed. One that was set right after the month has nothing left to do.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Moved twice',
      render: show(YEAR_START_TWICE),
    },
    {
      id: 'locked',
      kind: 'other',
      label: 'In a closed month',
      render: show(YEAR_START_TWICE, undefined, '2027-01-31'),
    },
    {
      id: 'loss',
      kind: 'other',
      label: 'A loss, too little moved',
      render: show(YEAR_START_LOSS),
    },
    {
      id: 'since',
      kind: 'other',
      label: 'Set right later in the year',
      render: show(YEAR_START_SINCE),
    },
    {
      id: 'later-year',
      kind: 'other',
      label: 'Set right by a later year',
      render: show(YEAR_START_LATER),
    },
    {
      id: 'evened',
      kind: 'other',
      label: 'Evened out an older year, then changed',
      render: show(YEAR_START_EVENED),
    },
    {
      id: 'missing',
      kind: 'other',
      label: 'Not moved yet',
      render: show(YEAR_START_MISSING),
    },
    {
      id: 'ask',
      kind: 'other',
      label: 'One more entry to ask about',
      render: show(YEAR_START_ASK),
    },
    {
      id: 'vi',
      kind: 'long',
      label: 'In Vietnamese',
      render: show(YEAR_START_TWICE, 'vi'),
    },
    {
      id: 'pl',
      kind: 'long',
      label: 'In Polish',
      render: show(YEAR_START_TWICE, 'pl'),
    },
  ],
  notApplicable: {
    focus: 'Its links have the app’s own focus ring.',
    disabled: 'Nothing in it can be used.',
    loading: 'It comes with its page, never on its own.',
    error: 'It comes with its page, never on its own.',
  },
});
