import { h } from 'vue';
import CarLimitSection from '../../src/components/CarLimitSection.vue';
import type { CarLimitPage } from '../../src/lib/carLimit';
import { as, SIGNED_IN, steps } from '../as';
import {
  CAR_37_BEFORE,
  CAR_37_ENTERED,
  CAR_AGAIN,
  CAR_ANSWERED,
  CAR_ASKED,
  CAR_ENDED,
  CAR_IN_37,
  CAR_LATE,
  CAR_NO_LIMIT,
  CAR_NOTE,
  CAR_OWED,
  CAR_PERIOD,
  CAR_SEVERAL,
  CAR_SPLIT,
} from '../sample/carLimit';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

const SAVED = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0009',
};
const OPEN = ['[data-test=car-limit-answer-now]'];
const LIMITED = [...OPEN, '[data-test=car-limit-answer][value=limited]'];
const SAVE = [...LIMITED, '[data-test=car-limit-save]'];
const section =
  (
    page: CarLimitPage,
    o: {
      act?: string[];
      who?: keyof typeof SIGNED_IN;
      lang?: 'vi';
      period?: string;
      api?: Answers;
    } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN[o.who ?? 'vnOwner'], lang: o.lang }, () =>
      answered(o.api ?? { setApprovalSettings: SAVED }, () =>
        steps(o.act ?? [], () =>
          h(CarLimitSection, {
            page,
            period: o.period ?? CAR_PERIOD,
            owner: (o.who ?? 'vnOwner') === 'vnOwner',
            reload: () => Promise.resolve(),
          })
        )
      )
    );

export default defineEntry({
  id: 'car-limit-section',
  title: 'VAT return: passenger cars over 1.6 billion đồng',
  group: 'Statements',
  source: 'CarLimitSection.vue',
  about:
    'Vietnam (issue 381): for each bill with fixed assets over 1.6 billion đồng, the owner says which passenger cars the limit applies to. The return then deducts VAT up to the limit only. What can’t be deducted is shown before saving. Here the save is answered from sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Not answered yet',
      render: section(CAR_ASKED),
    },
    {
      id: 'form',
      kind: 'other',
      label: 'The form: one car',
      alone: true,
      render: section(CAR_ASKED, { act: LIMITED }),
    },
    {
      id: 'filed',
      kind: 'other',
      label: 'The period is over: whether the return is filed',
      alone: true,
      render: section(CAR_ENDED, {
        act: [...LIMITED, '[data-test=car-limit-filed-answer][value=yes]'],
      }),
    },
    {
      id: 'answered',
      kind: 'other',
      label: 'Answered: off [25]',
      render: section(CAR_ANSWERED),
    },
    {
      id: 'late',
      kind: 'other',
      label: 'Filed, and more tax comes out of it: a supplementary return',
      render: section(CAR_LATE),
    },
    {
      id: 'no-limit',
      kind: 'other',
      label: 'Answered: the limit doesn’t apply',
      render: section(CAR_NO_LIMIT),
    },
    {
      id: 'in-37',
      kind: 'other',
      label: 'For [37] of a later return',
      render: section(CAR_IN_37),
    },
    {
      id: 'before',
      kind: 'other',
      label: 'After that return: in which one was it entered',
      render: section(CAR_37_BEFORE, { period: '2026-11' }),
    },
    {
      id: 'entered',
      kind: 'other',
      label: 'Entered in [37]',
      render: section(CAR_37_ENTERED),
    },
    {
      id: 'split',
      kind: 'other',
      label: 'The accountant shares the amount',
      render: section(CAR_SPLIT),
    },
    {
      id: 'note',
      kind: 'other',
      label: 'A later debit note: what is left of the price',
      render: section(CAR_NOTE, { period: '2026-10' }),
    },
    {
      id: 'again',
      kind: 'other',
      label: 'The bill changed: asked again',
      render: section(CAR_AGAIN),
    },
    {
      id: 'owed',
      kind: 'other',
      label: 'An import: for the accountant',
      render: section(CAR_OWED),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the button',
      focus: '[data-test=car-limit-answer-now]',
      render: section(CAR_ASKED),
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'A named approver: read only',
      render: section(CAR_ASKED, { who: 'namedApprover' }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving',
      render: section(CAR_ASKED, {
        act: SAVE,
        api: { setApprovalSettings: WAITING },
      }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: section(CAR_ASKED, {
        act: SAVE,
        api: { setApprovalSettings: refused(0, 'NETWORK', 'offline') },
      }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese: two cars, another line and a debit note',
      alone: true,
      render: section(CAR_SEVERAL, {
        lang: 'vi',
        act: [...LIMITED, '[data-test=car-limit-save]'],
      }),
    },
  ],
});
