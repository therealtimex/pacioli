import { h } from 'vue';
import ApprovalsDecided from '../../screens/ApprovalsDecided.vue';
import { clicked, SIGNED_IN } from '../../as';
import type { SampleSession } from '../../as';
import {
  DECIDED_US,
  DECIDED_VN,
  LONG_COMPANY,
  LONG_PARTY,
  WAITING_US,
  WAITING_VN,
} from '../../sample/decided';
import type { DecidedRequest, WaitingRequest } from '../../sample/decided';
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
    /** Issue 77: open on the Waiting tab, with these. */
    waiting?: WaitingRequest[];
  } = {}
) => {
  const own = o.who ?? SIGNED_IN.vnOwner;
  const waiting =
    o.waiting ??
    (own.companyView ? WAITING_VN : WAITING_US).slice(0, own.waiting ?? 0);
  // The menu's count is the tab's.
  const who = { ...own, waiting: waiting.length };
  return inShell(
    { who, route: o.page ? `/approvals?page=${o.page}` : '/approvals' },
    () =>
      h(ApprovalsDecided, {
        rows: o.rows ?? DECIDED_VN,
        state: o.state ?? 'ready',
        waiting,
        tab: o.waiting ? 'waiting' : 'decided',
      })
  );
};

/** One in three parties with a name as long as real ones get. */
const LONG_ROWS = DECIDED_VN.map((r, i) =>
  i % 3 === 1 && r.party ? { ...r, party: LONG_PARTY } : r
);

export default defineEntry({
  id: 'screen-approvals-decided',
  title: 'Approvals, waiting and decided',
  group: 'Screens',
  source: 'screens/ApprovalsDecided.vue',
  about:
    'The approvals list from the real parts, what waits (issue 77) and what was decided: the shell and its menu, PageHeader, Tabs, FilterBar, the list’s rows, Pager ("86 decided", 25 a page) and StateBlock. Signed in as the Vietnamese sample company’s owner (VND).',
  states: [
    {
      id: 'list',
      kind: 'default',
      label: '86 decided, the first 25',
      render: () => screen(),
    },
    {
      id: 'waiting',
      kind: 'other',
      label: 'Three waiting, oldest first; one changed since it was asked',
      render: () => screen({ waiting: WAITING_VN }),
    },
    {
      id: 'waiting-none',
      kind: 'other',
      label: 'None waiting',
      render: () => screen({ waiting: [] }),
    },
    {
      id: 'waiting-long',
      kind: 'other',
      label: 'Waiting, with a long party name',
      render: () =>
        screen({
          waiting: WAITING_VN.map((r) => ({ ...r, party: LONG_PARTY })),
        }),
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
