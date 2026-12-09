import { h } from 'vue';
import { amt, day, when, zoneName } from '../../../src/lib/format';
import { session } from '../../../src/lib/session';
import { zoneLabel } from '../../../src/lib/zone';
import { as, SIGNED_IN } from '../../as';
import type { SampleSession } from '../../as';
import { defineEntry } from '../../types';

const AT = '2026-11-30T23:30:00Z';

/** Label · value rows; a money value says its currency (data-currency). */
const rows = (items: [string, string, string?][]) =>
  h(
    'dl',
    { class: 'grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 tnum' },
    items.map(([k, v, currency]) =>
      h('div', { class: 'flex flex-wrap gap-x-2' }, [
        h('dt', { class: 'text-text-muted' }, `${k}:`),
        h('dd', { class: 'num', 'data-currency': currency }, v),
      ])
    )
  );

const money = (who: SampleSession = SIGNED_IN.owner) =>
  as(who, () =>
    rows([
      ['USD', amt('1234.5', 'USD'), 'USD'],
      ['USD, negative', amt('-1234.5', 'USD'), 'USD'],
      ['USD, zero', amt('0', 'USD'), 'USD'],
      ['VND', amt('1285000', 'VND'), 'VND'],
      ['VND, large', amt('-123456789000', 'VND'), 'VND'],
      ['PLN', amt('98765.43', 'PLN'), 'PLN'],
      ['A date', day('2026-11-30')],
      ['A time', when(AT)],
    ])
  );

export default defineEntry({
  id: 'pattern-money-dates',
  title: 'Money and dates',
  group: 'Patterns',
  source: 'lib/format.ts',
  about:
    'Every amount through amt (the currency’s own decimals, the true minus “−”, never a hyphen), every date through day, every time through when: in the company’s time zone, named.',
  states: [
    {
      id: 'usd',
      kind: 'default',
      label: 'USD (2 decimals), in English',
      render: () => money(),
    },
    {
      id: 'vnd',
      kind: 'other',
      label: 'VND (0 decimals, large amounts), in Vietnamese',
      alone: true,
      render: () => money({ ...SIGNED_IN.owner, lang: 'vi' }),
    },
    {
      id: 'pl',
      kind: 'long',
      label: 'In Polish: its separators and month names',
      alone: true,
      render: () => money({ ...SIGNED_IN.owner, lang: 'pl' }),
    },
    {
      id: 'minus-total',
      kind: 'other',
      label: 'The true minus inside a total row',
      render: () =>
        as(SIGNED_IN.owner, () =>
          h('table', { class: 'tbl' }, [
            h('tbody', null, [
              h('tr', null, [
                h('td', null, 'Sales'),
                h('td', { class: 'num' }, amt('12400', 'USD')),
              ]),
              h('tr', null, [
                h('td', null, 'Cost of goods'),
                h('td', { class: 'num' }, amt('-13650.25', 'USD')),
              ]),
              h('tr', { class: 'bg-surface-subtle font-bold' }, [
                h('td', null, 'Net profit'),
                h('td', { class: 'num' }, amt('-1250.25', 'USD')),
              ]),
            ]),
          ])
        ),
    },
    {
      id: 'company-zone',
      kind: 'other',
      label:
        'A company in Ho Chi Minh City, seen on a device elsewhere: its zone named',
      alone: true,
      render: () =>
        as({ ...SIGNED_IN.owner, timeZone: 'Asia/Ho_Chi_Minh' }, () =>
          rows([
            ['The company’s zone', zoneName()],
            [
              'This device’s zone',
              zoneLabel(
                Intl.DateTimeFormat().resolvedOptions().timeZone,
                session.lang
              ),
            ],
            ['2026-11-30 23:30 UTC, as shown', when(AT)],
          ])
        ),
    },
  ],
  notApplicable: {
    focus: 'amounts and dates are read, not focused',
    disabled: 'read, not used',
    loading: 'shown with their page',
    error:
      'an amount the server sends that isn’t a number shows as sent (lib/format)',
  },
});
