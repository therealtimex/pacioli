import { h } from 'vue';
import ApprovalsDecided from '../../screens/ApprovalsDecided.vue';
import { clicked, SIGNED_IN } from '../../as';
import type { SampleSession } from '../../as';
import {
  DECIDED_US,
  DECIDED_VN,
  LONG_COMPANY,
  LONG_PARTY,
} from '../../sample/decided';
import type { DecidedRequest } from '../../sample/decided';
import { inShell } from '../../screenShell';
import { defineEntry } from '../../types';

type State = 'ready' | 'loading' | 'error' | 'empty';

/** The Screen in the real shell, on /approvals (and its page). */
const screen = (
  o: {
    state?: State;
    rows?: DecidedRequest[];
    who?: SampleSession;
    page?: number;
  } = {}
) => {
  const who = o.who ?? SIGNED_IN.vnOwner;
  return inShell(
    { who, route: o.page ? `/approvals?page=${o.page}` : '/approvals' },
    () =>
      h(ApprovalsDecided, {
        rows: o.rows ?? DECIDED_VN,
        state: o.state ?? 'ready',
        waiting: who.waiting ?? 0,
      })
  );
};

/** One in three parties with a name as long as real ones get. */
const LONG_ROWS = DECIDED_VN.map((r, i) =>
  i % 3 === 1 && r.party ? { ...r, party: LONG_PARTY } : r
);

export default defineEntry({
  id: 'screen-approvals-decided',
  title: 'Approvals, decided',
  group: 'Screens',
  source: 'screens/ApprovalsDecided.vue',
  about:
    'The decided approvals list from the real parts: the shell and its menu, PageHeader, Tabs, FilterBar, the list’s rows, Pager ("86 decided", 25 a page) and StateBlock. Signed in as the Vietnamese sample company’s owner (VND).',
  states: [
    {
      id: 'list',
      kind: 'default',
      label: '86 decided, the first 25',
      render: () => screen(),
    },
    {
      id: 'filters',
      kind: 'other',
      label: 'Filters open (narrow: behind the Filters button)',
      render: () => clicked('[data-test=filters-toggle]', () => screen()),
    },
    {
      id: 'last-page',
      kind: 'disabled',
      label: 'The last page: Next is off',
      render: () => screen({ page: 4 }),
    },
    {
      id: 'empty',
      kind: 'other',
      label: 'Nothing decided yet',
      render: () => screen({ state: 'empty' }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Loading',
      render: () => screen({ state: 'loading' }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'Couldn’t load: Try again',
      render: () => screen({ state: 'error' }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Long party and company names',
      render: () =>
        screen({
          rows: LONG_ROWS,
          who: { ...SIGNED_IN.vnOwner, companyName: LONG_COMPANY },
        }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on Next page',
      focus: '[data-test=pager-next]',
      render: () => screen(),
    },
    {
      id: 'us',
      kind: 'other',
      label: 'The US sample company (USD)',
      render: () => screen({ who: SIGNED_IN.owner, rows: DECIDED_US }),
    },
  ],
});
