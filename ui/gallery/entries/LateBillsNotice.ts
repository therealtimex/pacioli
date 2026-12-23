import { h } from 'vue';
import LateBillsNotice from '../../src/components/LateBillsNotice.vue';
import type { LateBill } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { LATE_OPEN, LATE_WAITING } from '../sample/lateBills';
import { defineEntry } from '../types';

const show =
  (bills: LateBill[], own = false, lang?: 'vi' | 'pl') =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang }, () =>
      h(LateBillsNotice, { bills, own })
    );
const BOTH = [LATE_OPEN, LATE_WAITING];

export default defineEntry({
  id: 'late-bills-notice',
  title: 'Bills with a part in the wrong year’s costs',
  group: 'Document',
  source: 'LateBillsNotice.vue',
  about:
    'In Vietnam: a supplier’s bill dated in one year and entered after some of its goods had left in the next put their part of its discount, or of VAT that can’t be deducted, on its own year (issue 301). Month end and the corporate return list each bill; the bill’s own page says it without a title. The words come from the server and say what to do.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'At month end',
      render: show(BOTH),
    },
    {
      id: 'vi',
      kind: 'long',
      label: 'In Vietnamese',
      render: show(BOTH, false, 'vi'),
    },
    {
      id: 'pl',
      kind: 'long',
      label: 'In Polish',
      render: show(BOTH, false, 'pl'),
    },
    {
      id: 'own',
      kind: 'other',
      label: 'On the bill’s own page',
      render: show([LATE_WAITING], true),
    },
  ],
  notApplicable: {
    focus: 'Its links have the app’s own focus ring.',
    disabled: 'Nothing in it can be used.',
    loading: 'It comes with its page, never on its own.',
    error: 'It comes with its page, never on its own.',
  },
});
