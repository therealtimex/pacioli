import { h } from 'vue';
import CarLimitStays from '../../src/components/CarLimitStays.vue';
import type { CarLimitPage } from '../../src/lib/carLimit';
import { as, SIGNED_IN, steps } from '../as';
import {
  CAR_37_ENTERED,
  CAR_37_TWICE,
  CAR_37_UNSAID,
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
const UNMARK = '[data-test=car-limit-unmark]';
const stays =
  (
    page: CarLimitPage,
    o: { in37?: string; act?: string[]; lang?: 'vi'; api?: Answers } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang: o.lang }, () =>
      answered(o.api ?? { setApprovalSettings: SAVED }, () =>
        steps(o.act ?? [], () =>
          h(CarLimitStays, {
            bill: page.bills[0],
            amount: '40000000.00',
            in37: o.in37,
          })
        )
      )
    );

export default defineEntry({
  id: 'car-limit-stays',
  title: 'VAT return: why the answer about a car stays',
  group: 'Statements',
  source: 'CarLimitStays.vue',
  about:
    'Vietnam (issue 381): a filed return goes by the answer, so it can’t be lowered or taken back. In [37] the owner can still say that it isn’t in that return, or save that it is.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Off [25] of a filed return',
      render: stays(CAR_OVER),
    },
    {
      id: 'marked',
      kind: 'other',
      label: 'In [37] of a filed return',
      render: stays(CAR_37_ENTERED),
    },
    {
      id: 'twice',
      kind: 'other',
      label: 'In [37] of two returns: the latest first',
      render: stays(CAR_37_TWICE),
    },
    {
      id: 'said',
      kind: 'other',
      label: 'Said just now to be in [37]',
      render: stays(CAR_37_UNSAID, { in37: '2026-10' }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the button',
      focus: UNMARK,
      render: stays(CAR_37_ENTERED),
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'While it is saving, the button waits',
      render: stays(CAR_37_ENTERED, {
        act: [UNMARK],
        api: { setApprovalSettings: WAITING },
      }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving',
      render: stays(CAR_37_ENTERED, {
        act: [UNMARK],
        api: { setApprovalSettings: WAITING },
      }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: stays(CAR_37_ENTERED, {
        act: [UNMARK],
        api: { setApprovalSettings: refused(0, 'NETWORK', 'offline') },
      }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese, said just now',
      render: stays(CAR_37_UNSAID, { in37: '2026-10', lang: 'vi' }),
    },
  ],
});
