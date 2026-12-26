import { h } from 'vue';
import CarLimitFiled from '../../src/components/CarLimitFiled.vue';
import type { CarFiled, CarLimitPage } from '../../src/lib/carLimit';
import { as, SIGNED_IN } from '../as';
import { CAR_ENDED, CAR_LATE, CAR_OVER } from '../sample/carLimit';
import { defineEntry } from '../types';

const filed =
  (
    page: CarLimitPage,
    o: { value?: CarFiled; missing?: boolean; lang?: 'vi' } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang: o.lang }, () =>
      h(CarLimitFiled, {
        bill: page.bills[0],
        modelValue: o.value ?? null,
        missing: !!o.missing,
      })
    );

export default defineEntry({
  id: 'car-limit-filed',
  title: 'VAT return: what the filed return has of a car’s VAT',
  group: 'Statements',
  source: 'CarLimitFiled.vue',
  about:
    'Vietnam (issue 381): once the bill’s period is over, whether its return is filed. If an answer before took something off [25], also whether a filed return has that: then the answer can’t be lowered or taken back.',
  notApplicable: {
    disabled: 'It is only asked while it can be answered.',
    loading: 'The form around it saves.',
    error: 'The form around it shows a refusal.',
  },
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'The first answer',
      render: filed(CAR_ENDED),
    },
    {
      id: 'changed',
      kind: 'other',
      label: 'Changing an answer that came before the return was filed',
      render: filed(CAR_OVER, { value: 'declared' }),
    },
    {
      id: 'supplement',
      kind: 'other',
      label: 'Changing an answer that came after it',
      render: filed(CAR_LATE),
    },
    {
      id: 'missing',
      kind: 'other',
      label: 'Saved without a choice',
      render: filed(CAR_ENDED, { missing: true }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on a choice',
      focus: '[data-test=car-limit-filed-answer]',
      render: filed(CAR_OVER),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese',
      render: filed(CAR_LATE, { lang: 'vi' }),
    },
  ],
});
