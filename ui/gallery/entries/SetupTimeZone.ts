import { h } from 'vue';
import SetupTimeZone from '../../src/components/SetupTimeZone.vue';
import type { SetupCountry } from '../../src/lib/setup';
import { defineEntry } from '../types';

const country = (over: Partial<SetupCountry>): SetupCountry => ({
  name: 'Vietnam',
  code: 'vn',
  currency: 'VND',
  fiscalYearStart: null,
  dateFormat: 'dd/MM/yyyy',
  timeZone: 'Asia/Ho_Chi_Minh',
  charts: ['TT133'],
  defaultChart: 'TT133',
  ...over,
});
const US = country({
  name: 'United States',
  code: 'us',
  currency: 'USD',
  timeZone: null,
  timeZones: [
    'America/New_York',
    'America/Chicago',
    'America/Denver',
    'America/Los_Angeles',
  ],
});
const field = (c: SetupCountry, modelValue = '', issue = '', id = 'g-stz') =>
  h(SetupTimeZone, { country: c, modelValue, issue, id });

export default defineEntry({
  id: 'setup-time-zone',
  title: 'Setup: time zone',
  group: 'Setup',
  source: 'SetupTimeZone.vue',
  about:
    'A new company’s time zone (#84): the country’s, said; asked (optional) when the country has no single one, or the company starts on UTC. ui r135: the country’s zones first, this computer’s zone in one tap, a refusal from the quoted name on.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'The country gives one (Vietnam)',
      render: () => field(country({})),
    },
    {
      id: 'asks',
      kind: 'other',
      label: 'The country has several (United States): asked, optional',
      render: () => field(US, '', '', 'g-stz-1'),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on the field',
      focus: '#g-stz-2',
      render: () => field(US, 'America/Chicago', '', 'g-stz-2'),
    },
    {
      id: 'error',
      kind: 'error',
      label:
        'The server refuses an alias, in its words (its "timeZone:" dropped)',
      render: () =>
        field(
          US,
          'US/Pacific',
          'timeZone: "US/Pacific" is an alias: use the name it stands for (America/Los_Angeles)',
          'g-stz-3'
        ),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long country name',
      render: () =>
        field(
          country({
            name: 'South Georgia and the South Sandwich Islands',
            timeZone: null,
            timeZones: [],
          }),
          '',
          '',
          'g-stz-4'
        ),
    },
  ],
  notApplicable: {
    disabled:
      'setup never locks the field; the whole form waits while it is sent',
    loading:
      'the countries arrive with the page; the field has nothing of its own to load',
  },
});
