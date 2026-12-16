import { h } from 'vue';
import ScheduleSeSection from '../../src/components/ScheduleSeSection.vue';
import { as, SIGNED_IN, steps } from '../as';
import {
  SCHEDULE_SE_CAPPED,
  SCHEDULE_SE_LOSS_UNPLACED,
  SCHEDULE_SE_NONE,
  SCHEDULE_SE_PAST,
  SCHEDULE_SE_TAX,
  SCHEDULE_SE_UNDER,
  SCHEDULE_SE_UNDER_UNPLACED,
} from '../sample/scheduleSe';
import { answered, refused, views, WAITING } from '../sampleApi';
import { defineEntry } from '../types';

const section =
  (
    answer: Parameters<typeof views>[0][string],
    o: { act?: string[]; lang?: 'vi' | 'pl' } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.owner, lang: o.lang }, () =>
      answered({ view: views({ 'schedule-se-preview': answer }) }, () =>
        steps(o.act ?? [], () => h(ScheduleSeSection, { year: '2026' }))
      )
    );

export default defineEntry({
  id: 'schedule-se-section',
  title: 'Schedule C: self-employment tax so far',
  group: 'Statements',
  source: 'ScheduleSeSection.vue',
  about:
    'At the bottom of the Schedule C page (issue 177), read only and a preview: what this business’s profit so far means for Schedule SE, by the form’s lines, and Form 1040-ES’s four payment dates with the next one marked. Under $400, or with no profit, it says so in words and keeps the dates. While an account is on no Schedule C line it says “Not final” first and never that there is no tax. What it leaves out is closed, with the first two named. Here the read is answered from sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: '91,000.00 of profit to July 20; the third payment is next',
      render: section({ scheduleSe: SCHEDULE_SE_TAX }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on What this leaves out',
      focus: '[data-test=schedule-se-leaves-out] summary',
      render: section({ scheduleSe: SCHEDULE_SE_TAX }),
    },
    {
      id: 'leaves-out-open',
      kind: 'other',
      label: 'What this leaves out, open',
      render: section(
        { scheduleSe: SCHEDULE_SE_TAX },
        {
          act: ['[data-test=schedule-se-leaves-out] summary'],
        }
      ),
    },
    {
      id: 'capped',
      kind: 'long',
      label: '250,000.00: social security stops at the limit',
      render: section({ scheduleSe: SCHEDULE_SE_CAPPED }),
    },
    {
      id: 'under',
      kind: 'other',
      label: 'Net earnings under $400',
      render: section({ scheduleSe: SCHEDULE_SE_UNDER }),
    },
    {
      id: 'no-profit',
      kind: 'other',
      label: 'No profit so far: words, and the dates',
      render: section({ scheduleSe: SCHEDULE_SE_NONE }),
    },
    {
      id: 'under-not-final',
      kind: 'other',
      label: 'Under $400 with an account on no line: not final',
      render: section({ scheduleSe: SCHEDULE_SE_UNDER_UNPLACED }),
    },
    {
      id: 'loss-not-final',
      kind: 'other',
      label: 'A loss with an account on no line: not final',
      render: section({ scheduleSe: SCHEDULE_SE_LOSS_UNPLACED }),
    },
    {
      id: 'past',
      kind: 'other',
      label: 'The year has ended: no “so far”; the January payment is next',
      render: section({ scheduleSe: SCHEDULE_SE_PAST }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Loading',
      render: section(WAITING),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached: Try again',
      render: section(refused(0, 'NETWORK', 'offline')),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      alone: true,
      render: section({ scheduleSe: SCHEDULE_SE_TAX }, { lang: 'vi' }),
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'In Polish, not final',
      alone: true,
      render: section(
        { scheduleSe: SCHEDULE_SE_UNDER_UNPLACED },
        { lang: 'pl' }
      ),
    },
  ],
  notApplicable: {
    disabled: 'Nothing on it can be disabled: it is read only.',
  },
});
