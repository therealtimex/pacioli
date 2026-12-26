import { h } from 'vue';
import CarLimitFollowUp from '../../src/components/CarLimitFollowUp.vue';
import type { CarLimitPage } from '../../src/lib/carLimit';
import { as, SIGNED_IN, steps } from '../as';
import { CAR_37_BEFORE, CAR_NOTE, CAR_SPLIT } from '../sample/carLimit';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

const SAVED = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0009',
};
const SAVE = ['[data-test=car-limit-follow-save]'];
const CHOSEN: (string | [string, string])[] = [
  ['[data-test=car-limit-which]', '2026-10'],
  ...SAVE,
];
const form =
  (
    page: CarLimitPage,
    step: 'split' | 'entered' | 'note',
    o: { act?: (string | [string, string])[]; lang?: 'vi'; api?: Answers } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang: o.lang }, () =>
      answered(o.api ?? { setApprovalSettings: SAVED }, () =>
        steps(o.act ?? [], () =>
          h(CarLimitFollowUp, { bill: page.bills[0], step, period: '2026-10' })
        )
      )
    );

export default defineEntry({
  id: 'car-limit-follow-up',
  title: 'VAT return: after the answer about a car',
  group: 'Statements',
  source: 'CarLimitFollowUp.vue',
  about:
    'Vietnam (issue 381): what the owner is asked later: how the accountant shares the VAT between two returns, in which return’s [37] it was entered, and what a debit note left of the car’s price.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'In which return it was entered',
      render: form(CAR_37_BEFORE, 'entered'),
    },
    {
      id: 'split',
      kind: 'other',
      label: 'The accountant’s share for the bill’s own return',
      render: form(CAR_SPLIT, 'split'),
    },
    {
      id: 'note',
      kind: 'other',
      label: 'What a debit note left of the price',
      render: form(CAR_NOTE, 'note'),
    },
    {
      id: 'missing',
      kind: 'other',
      label: 'Saved without an amount',
      render: form(CAR_NOTE, 'note', { act: SAVE }),
    },
    {
      id: 'no-return',
      kind: 'other',
      label: 'Saved without a return',
      render: form(CAR_37_BEFORE, 'entered', { act: SAVE }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the return',
      focus: '[data-test=car-limit-which]',
      render: form(CAR_37_BEFORE, 'entered'),
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'While it is saving, the button waits',
      render: form(CAR_37_BEFORE, 'entered', {
        act: CHOSEN,
        api: { setApprovalSettings: WAITING },
      }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving',
      render: form(CAR_37_BEFORE, 'entered', {
        act: CHOSEN,
        api: { setApprovalSettings: WAITING },
      }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: form(CAR_37_BEFORE, 'entered', {
        act: CHOSEN,
        api: { setApprovalSettings: refused(0, 'NETWORK', 'offline') },
      }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese',
      render: form(CAR_SPLIT, 'split', { lang: 'vi', act: SAVE }),
    },
  ],
});
