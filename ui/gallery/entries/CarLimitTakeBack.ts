import { h } from 'vue';
import CarLimitTakeBack from '../../src/components/CarLimitTakeBack.vue';
import type { CarLimitPage } from '../../src/lib/carLimit';
import { as, SIGNED_IN, steps } from '../as';
import {
  CAR_37_ENTERED,
  CAR_37_UNSAID,
  CAR_ANSWERED,
  CAR_IN_37,
  CAR_LATE,
  CAR_OVER,
} from '../sample/carLimit';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

const SAVED = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0009',
};
const SAVE = '[data-test=car-limit-take-back-save]';
const FILED = '[data-test=car-limit-filed-answer][value=declared]';
const form =
  (
    page: CarLimitPage,
    o: { act?: string[]; lang?: 'vi'; api?: Answers } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang: o.lang }, () =>
      answered(o.api ?? { setApprovalSettings: SAVED }, () =>
        steps(o.act ?? [], () => h(CarLimitTakeBack, { bill: page.bills[0] }))
      )
    );

export default defineEntry({
  id: 'car-limit-take-back',
  title: 'VAT return: taking back the answer about a car',
  group: 'Statements',
  source: 'CarLimitTakeBack.vue',
  about:
    'Vietnam (issue 381): what taking the answer back changes, before it is done. Once the period is over the owner says what the filed return has; if it has the answer, it stays.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'The period is over',
      render: form(CAR_OVER),
    },
    {
      id: 'running',
      kind: 'other',
      label: 'The period isn’t over',
      render: form(CAR_ANSWERED),
    },
    {
      id: 'later',
      kind: 'other',
      label: 'The amount is for [37] of a later return',
      render: form(CAR_IN_37),
    },
    {
      id: 'stays',
      kind: 'other',
      label: 'A filed return has it: the answer stays',
      render: form(CAR_OVER, { act: [FILED] }),
    },
    {
      id: 'unsaid',
      kind: 'other',
      label: 'For [37] of a return that can be filed: whether one has it',
      render: form(CAR_37_UNSAID, { act: [SAVE] }),
    },
    {
      id: 'entered',
      kind: 'other',
      label: 'In [37] of a filed return: the answer stays',
      render: form(CAR_37_ENTERED),
    },
    {
      id: 'missing',
      kind: 'other',
      label: 'Without a choice',
      render: form(CAR_LATE, { act: [SAVE] }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the button',
      focus: SAVE,
      render: form(CAR_ANSWERED),
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'While it is saving, the button waits',
      render: form(CAR_ANSWERED, {
        act: [SAVE],
        api: { setApprovalSettings: WAITING },
      }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving',
      render: form(CAR_ANSWERED, {
        act: [SAVE],
        api: { setApprovalSettings: WAITING },
      }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: form(CAR_ANSWERED, {
        act: [SAVE],
        api: { setApprovalSettings: refused(0, 'NETWORK', 'offline') },
      }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese: the answer stays',
      render: form(CAR_LATE, { lang: 'vi', act: [FILED] }),
    },
  ],
});
