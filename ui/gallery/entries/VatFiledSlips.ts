import { h } from 'vue';
import VatFiledSlips from '../../src/components/VatFiledSlips.vue';
import type { VatFiledPage } from '../../src/lib/vatFiled';
import { as, SIGNED_IN, steps } from '../as';
import {
  FILED_SLIPS,
  FILED_SLIPS_ONE,
  FILED_SLIPS_SAID,
} from '../sample/vatFiled';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

const SAVED = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0010',
};
const OPEN = ['[data-test=vat-filed-slips-open]'];
const SAVE = [...OPEN, '[data-test=vat-filed-slips-save]'];
const slips =
  (
    page: VatFiledPage,
    o: {
      act?: (string | [string, string])[];
      lang?: 'vi';
      api?: Answers;
      owner?: boolean;
    } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang: o.lang }, () =>
      answered(o.api ?? { setApprovalSettings: SAVED }, () =>
        steps(o.act ?? [], () =>
          h(VatFiledSlips, { page, owner: o.owner ?? true })
        )
      )
    );

export default defineEntry({
  id: 'vat-filed-slips',
  title: 'VAT return: the customs slips on a filed return',
  group: 'Statements',
  source: 'VatFiledSlips.vue',
  about:
    'Vietnam (issue 403): when the filed [24a] doesn’t tell which customs payment slips were in it, the owner says it slip by slip. An empty field is no answer; 0 says that none of the slip was in it.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Two slips need an answer',
      render: slips(FILED_SLIPS),
    },
    {
      id: 'form',
      kind: 'other',
      label: 'The owner says what [24a] had',
      render: slips(FILED_SLIPS, { act: OPEN }),
    },
    {
      id: 'answered',
      kind: 'other',
      label: 'Answered: one in full, one not at all',
      render: slips(FILED_SLIPS_SAID),
    },
    {
      id: 'one',
      kind: 'other',
      label: 'One is answered, the other still needs an answer',
      render: slips(FILED_SLIPS_ONE),
    },
    {
      id: 'reader',
      kind: 'disabled',
      label: 'Somebody who can’t record: no button',
      render: slips(FILED_SLIPS, { owner: false }),
    },
    {
      id: 'part',
      kind: 'other',
      label: 'A part of one slip, beside the sums',
      render: slips(FILED_SLIPS, {
        act: [
          ...OPEN,
          ['#vat-filed-slip-2026-08-0', '17.000.000'],
          ['#vat-filed-slip-2026-08-1', '16.000.000'],
        ],
      }),
    },
    {
      id: 'too-much',
      kind: 'other',
      label: 'More than the slip has left',
      render: slips(FILED_SLIPS, {
        act: [
          ...OPEN,
          ['#vat-filed-slip-2026-08-1', '40.000.000'],
          '[data-test=vat-filed-slips-save]',
        ],
      }),
    },
    {
      id: 'missing',
      kind: 'other',
      label: 'Saved without any answer',
      render: slips(FILED_SLIPS, { act: SAVE }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on an amount',
      focus: '[data-test=vat-filed-slip-amount]',
      render: slips(FILED_SLIPS, { act: OPEN }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving',
      render: slips(FILED_SLIPS_SAID, {
        act: SAVE,
        api: { setApprovalSettings: WAITING },
      }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: slips(FILED_SLIPS_SAID, {
        act: SAVE,
        api: { setApprovalSettings: refused(0, 'NETWORK', 'offline') },
      }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese',
      alone: true,
      render: slips(FILED_SLIPS, { lang: 'vi', act: SAVE }),
    },
  ],
});
