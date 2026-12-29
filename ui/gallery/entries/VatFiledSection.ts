import { h } from 'vue';
import VatFiledSection from '../../src/components/VatFiledSection.vue';
import type { VatFiledPage } from '../../src/lib/vatFiled';
import { as, SIGNED_IN, steps } from '../as';
import {
  FILED,
  FILED_BEFORE_MISSING,
  FILED_LEFT_OUT,
  FILED_NONE,
  FILED_ONLY_43,
  FILED_TWICE,
  FILED_UNREAD,
  FILED_WRONG,
} from '../sample/vatFiled';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

const SAVED = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0009',
};
const RECORD = ['[data-test=vat-filed-record]'];
const VIEW = ['[data-test=vat-filed-view]'];
const section =
  (
    page: VatFiledPage,
    o: {
      act?: string[];
      who?: keyof typeof SIGNED_IN;
      lang?: 'vi';
      api?: Answers;
      stated?: { '37'?: string; '38'?: string };
    } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN[o.who ?? 'vnOwner'], lang: o.lang }, () =>
      answered(o.api ?? { setApprovalSettings: SAVED }, () =>
        steps(o.act ?? [], () =>
          h(VatFiledSection, {
            page,
            stated: o.stated,
            owner: (o.who ?? 'vnOwner') === 'vnOwner',
            reload: () => Promise.resolve(),
          })
        )
      )
    );

export default defineEntry({
  id: 'vat-filed-section',
  title: 'VAT return: as it was filed',
  group: 'Statements',
  source: 'VatFiledSection.vue',
  about:
    'Vietnam (issue 403): the owner records the figures of the VAT return that was filed. The next return then takes [22] from its [43]. What Pacioli shows stands beside the typed figures, with the difference in words before saving. Nothing is sent to the tax office. Here the save is answered from sample data.',
  states: [
    {
      id: 'stated',
      kind: 'state',
      label: 'What the owner stated for [37] and [38] stands beside',
      render: section(FILED_NONE, {
        act: RECORD,
        stated: { '37': '3000000', '38': '0' },
      }),
    },
    {
      id: 'default',
      kind: 'default',
      label: 'No filing recorded',
      render: section(FILED_NONE),
    },
    {
      id: 'form',
      kind: 'other',
      label: 'The form, empty',
      alone: true,
      render: section(FILED_NONE, { act: RECORD }),
    },
    {
      id: 'mistake',
      kind: 'other',
      label: 'Entered, with a difference: a typing mistake is corrected',
      alone: true,
      render: section(FILED_WRONG, {
        act: [...VIEW, '[data-test=vat-filed-correct]'],
      }),
    },
    {
      id: 'saved',
      kind: 'other',
      label: 'Saved, with VAT paid at customs in [24a]',
      render: section(FILED),
    },
    {
      id: 'record',
      kind: 'other',
      label: 'The record, after a supplementary return',
      render: section(FILED_TWICE, { act: VIEW }),
    },
    {
      id: 'undo',
      kind: 'other',
      label: 'Taking the record back',
      alone: true,
      render: section(FILED, {
        act: [...VIEW, '[data-test=vat-filed-take-back]'],
      }),
    },
    {
      id: 'before',
      kind: 'other',
      label: 'Nothing recorded for the month before',
      render: section(FILED_BEFORE_MISSING),
    },
    {
      id: 'before-form',
      kind: 'other',
      label: 'The form, with VAT that Pacioli named for [38]',
      alone: true,
      render: section(FILED_BEFORE_MISSING, { act: RECORD }),
    },
    {
      id: 'only-43',
      kind: 'other',
      label: 'Before July 2026: only what was carried forward',
      alone: true,
      render: section(FILED_ONLY_43, { act: RECORD }),
    },
    {
      id: 'left-out',
      kind: 'other',
      label: 'A record that can’t be used any more',
      render: section(FILED_LEFT_OUT),
    },
    {
      id: 'unread',
      kind: 'other',
      label: 'Pacioli’s own return can’t be worked out',
      render: section(FILED_UNREAD),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the button',
      focus: '[data-test=vat-filed-record]',
      render: section(FILED_NONE),
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'A named approver: read only',
      render: section(FILED, { who: 'namedApprover', act: VIEW }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Taking the record back',
      alone: true,
      render: section(FILED, {
        act: [
          ...VIEW,
          '[data-test=vat-filed-take-back]',
          '[data-test=vat-filed-undo]',
        ],
        api: { setApprovalSettings: WAITING },
      }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      alone: true,
      render: section(FILED_WRONG, {
        act: [
          ...VIEW,
          '[data-test=vat-filed-correct]',
          '[data-test=vat-filed-save]',
        ],
        api: { setApprovalSettings: refused(0, 'NETWORK', 'offline') },
      }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese, with every message of an empty form',
      alone: true,
      render: section(FILED_BEFORE_MISSING, {
        lang: 'vi',
        act: [...RECORD, '[data-test=vat-filed-save]'],
      }),
    },
  ],
});
