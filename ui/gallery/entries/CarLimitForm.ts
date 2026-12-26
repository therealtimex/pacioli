import { h } from 'vue';
import CarLimitForm from '../../src/components/CarLimitForm.vue';
import type { CarLimitPage } from '../../src/lib/carLimit';
import { as, SIGNED_IN, steps } from '../as';
import {
  CAR_ANSWERED,
  CAR_ASKED,
  CAR_ENDED,
  CAR_OVER,
  CAR_SEVERAL,
} from '../sample/carLimit';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

const SAVED = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0009',
};
const SAVE = '[data-test=car-limit-save]';
const LIMITED = '[data-test=car-limit-answer][value=limited]';
const form =
  (
    page: CarLimitPage,
    o: { act?: string[]; lang?: 'vi'; api?: Answers } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang: o.lang }, () =>
      answered(o.api ?? { setApprovalSettings: SAVED }, () =>
        steps(o.act ?? [], () => h(CarLimitForm, { bill: page.bills[0] }))
      )
    );

export default defineEntry({
  id: 'car-limit-form',
  title: 'VAT return: which cars are on a bill',
  group: 'Statements',
  source: 'CarLimitForm.vue',
  about:
    'Vietnam (issue 381): one of four answers for each line over 1.6 billion đồng, the price of each car the limit applies to, and, when the return can be filed already, whether it is. The VAT that can’t be deducted is shown before saving.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Nothing chosen',
      render: form(CAR_ASKED),
    },
    {
      id: 'limited',
      kind: 'other',
      label: 'The limit applies: the price from the bill',
      render: form(CAR_ASKED, { act: [LIMITED] }),
    },
    {
      id: 'change',
      kind: 'other',
      label: 'Changing an answer: it is filled in',
      render: form(CAR_ANSWERED),
    },
    {
      id: 'filed-less',
      kind: 'other',
      label: 'Less than the filed return has: the answer stays',
      render: form(CAR_OVER, {
        act: [
          '[data-test=car-limit-answer][value=dealerDisplay]',
          '[data-test=car-limit-filed-answer][value=declared]',
        ],
      }),
    },
    {
      id: 'missing',
      kind: 'other',
      label: 'Saved too early: what is missing',
      render: form(CAR_ENDED, { act: [LIMITED, SAVE] }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on an answer',
      focus: LIMITED,
      render: form(CAR_ASKED),
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'While it is saving, the button waits',
      render: form(CAR_ASKED, {
        act: [LIMITED, SAVE],
        api: { setApprovalSettings: WAITING },
      }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving',
      render: form(CAR_ASKED, {
        act: [LIMITED, SAVE],
        api: { setApprovalSettings: WAITING },
      }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: form(CAR_ASKED, {
        act: [LIMITED, SAVE],
        api: { setApprovalSettings: refused(0, 'NETWORK', 'offline') },
      }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese: two cars, another line and a debit note',
      alone: true,
      render: form(CAR_SEVERAL, { lang: 'vi', act: [LIMITED] }),
    },
  ],
});
