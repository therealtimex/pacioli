import { h } from 'vue';
import CarLimitIn37 from '../../src/components/CarLimitIn37.vue';
import type { CarIn37 } from '../../src/lib/carLimit';
import { as, SIGNED_IN, steps } from '../as';
import { CAR_37_UNSAID } from '../sample/carLimit';
import { defineEntry } from '../types';

const YES = '[data-test=car-limit-in37-answer][value=yes]';
const asked =
  (
    o: { value?: CarIn37; missing?: boolean; lang?: 'vi'; act?: string[] } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang: o.lang }, () =>
      steps(o.act ?? [], () =>
        h(CarLimitIn37, {
          bill: CAR_37_UNSAID.bills[0],
          modelValue: o.value,
          missing: !!o.missing,
        })
      )
    );

export default defineEntry({
  id: 'car-limit-in37',
  title: 'VAT return: whether a filed return has a car’s VAT in [37]',
  group: 'Statements',
  source: 'CarLimitIn37.vue',
  about:
    'Vietnam (issue 381): asked before an answer is changed or taken back, once the return with [37] can be filed and nobody marked it. If a filed return has it, the answer can’t be lowered or taken back.',
  notApplicable: {
    disabled: 'It is only asked while it can be answered.',
    loading: 'The form around it saves.',
    error: 'The form around it shows a refusal.',
  },
  states: [
    { id: 'default', kind: 'default', label: 'Not said yet', render: asked() },
    {
      id: 'which',
      kind: 'other',
      label: 'It is: in which return',
      render: asked({ act: [YES] }),
    },
    {
      id: 'said',
      kind: 'other',
      label: 'It is, with the return',
      render: asked({ value: '2026-10' }),
    },
    {
      id: 'missing',
      kind: 'other',
      label: 'Saved without a choice',
      render: asked({ missing: true }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on a choice',
      focus: '[data-test=car-limit-in37-answer]',
      render: asked(),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese, without the return',
      render: asked({ missing: true, lang: 'vi', act: [YES] }),
    },
  ],
});
