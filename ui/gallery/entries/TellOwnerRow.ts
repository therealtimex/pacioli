import { h } from 'vue';
import TellOwnerRow from '../../src/components/TellOwnerRow.vue';
import type { TellOwner } from '../../src/lib/tellOwner';
import { as, SIGNED_IN, steps } from '../as';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

const OFF: TellOwner = {
  what: 'off',
  language: null,
  unreadable: false,
  last: null,
};
const ON: TellOwner = { ...OFF, what: 'paidTwice', language: 'vi' };
const LAST = {
  report: 'controlFinding-2026-12-29',
  day: '2026-12-29',
  things: 3,
  confirmed: true,
};
const OPEN = '#tell-owner-change';
const ALL = '[data-test=tell-owner-all]';
const SAVE = '#tell-owner-edit button[type=submit]';
/** The row's own read, then the save; `after` is what it reads then. */
const show =
  (
    tellOwner: TellOwner,
    act: string[] = [],
    save: Answers['setApprovalSettings'] = {
      settings: { requireSecondApprover: false },
      changed: true,
      actionId: 'APA-0308',
      tellOwnerRequest: { changed: true, actionId: 'APA-0308', setAside: 12 },
    } as never,
    who = SIGNED_IN.vnOwner,
    after = tellOwner
  ) =>
  () => {
    let reads = 0;
    return as(who, () =>
      answered(
        {
          approvalSettings: () =>
            ({
              settings: { tellOwner: reads++ ? after : tellOwner },
            } as never),
          setApprovalSettings: save,
        },
        () => steps(act, () => h(TellOwnerRow))
      )
    );
  };

export default defineEntry({
  id: 'tell-owner-row',
  title: 'Control findings: new findings each working morning',
  group: 'Statements',
  source: 'TellOwnerRow.vue',
  about:
    'On Control findings, the owner only (issue 308): which new findings their agent tells them of each working morning, off until chosen, and in which language. What is open when it is chosen is set aside and not sent; the row says how many, once, after the save. Here it is answered from sample data.',
  states: [
    { id: 'default', kind: 'default', label: 'Off', render: show(OFF) },
    {
      id: 'on',
      kind: 'other',
      label: 'On, no message yet',
      render: show(ON),
    },
    {
      id: 'last',
      kind: 'other',
      label: 'On, with its last message',
      render: show({ ...ON, what: 'all', last: LAST }),
    },
    {
      id: 'unsure',
      kind: 'other',
      label: 'The agent didn’t confirm the last message',
      render: show({ ...ON, last: { ...LAST, confirmed: false } }),
    },
    {
      id: 'unreadable',
      kind: 'other',
      label: 'The earlier choice can’t be read',
      render: show({ ...OFF, unreadable: true }),
    },
    {
      id: 'form',
      kind: 'other',
      label: 'The choice open',
      render: show(OFF, [OPEN, ALL]),
    },
    {
      id: 'saved',
      kind: 'other',
      label: 'Saved: how many were set aside',
      render: show(OFF, [OPEN, ALL, SAVE], undefined, undefined, {
        ...ON,
        what: 'all',
        language: 'en',
      }),
    },
    {
      id: 'vietnamese',
      kind: 'other',
      label: 'The choice open, the page in Vietnamese',
      alone: true,
      render: show({ ...ON, last: LAST }, [OPEN, ALL], undefined, {
        ...SIGNED_IN.vnOwner,
        lang: 'vi',
      }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on Change',
      focus: OPEN,
      render: show(OFF),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving',
      render: show(OFF, [OPEN, ALL, SAVE], WAITING),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: show(OFF, [OPEN, ALL, SAVE], refused(0, 'NETWORK', 'offline')),
    },
  ],
  notApplicable: {
    disabled: 'Save waits only while saving (the loading state).',
    long: 'Chosen from lists only: nothing typed.',
  },
});
