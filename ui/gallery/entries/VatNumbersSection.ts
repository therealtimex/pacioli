import { h } from 'vue';
import VatNumbersSection from '../../src/components/VatNumbersSection.vue';
import type { VatNumbersPage } from '../../src/lib/vatNumbers';
import { as, SIGNED_IN, steps } from '../as';
import {
  NUMBERS,
  NUMBERS_BOTH,
  NUMBERS_GIVEN,
  NUMBERS_NO_METHOD,
  NUMBERS_PREVIEW,
  NUMBERS_PREVIEW_EARLY,
  NUMBERS_PREVIEW_MORE,
  NUMBERS_TWO,
} from '../sample/vatNumbers';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

const START = ['[data-test=vat-numbers-start]'];
const NEXT = '[data-test=vat-numbers-next]';
const LAST = [...START, NEXT];
const CHECK = [...LAST, '[data-test=vat-numbers-last-unknown]', NEXT];
const settings = (more: object) => ({
  settings: { requireSecondApprover: false, ...more },
});
const section =
  (
    page: VatNumbersPage,
    o: {
      act?: (string | [string, string])[];
      owner?: boolean;
      lang?: 'vi';
      preview?: typeof NUMBERS_PREVIEW;
      save?: Answers['setApprovalSettings'];
    } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang: o.lang }, () =>
      answered(
        {
          vatNumbers: (_token, choice) =>
            settings(
              choice
                ? { vatNumbersPreview: o.preview ?? NUMBERS_PREVIEW }
                : { vatNumbers: page }
            ),
          setApprovalSettings: o.save ?? {
            ...settings({}),
            changed: true,
            actionId: 'APA-0009',
          },
        },
        () =>
          steps(o.act ?? [], () =>
            h(VatNumbersSection, {
              owner: o.owner ?? true,
              reload: () => Promise.resolve(),
            })
          )
      )
    );

export default defineEntry({
  id: 'vat-numbers-section',
  title: 'VAT return: accounts without their number',
  group: 'Statements',
  source: 'VatNumbersSection.vue',
  about:
    'Vietnam (issue 419): a company file from another program can have its VAT on accounts without the numbers 33311 and 1331, so there are no VAT lists and no return. The owner says which accounts they are and which return was filed last, and sees all that changes before the one yes. Nothing is posted. Here the answers are sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'No account has the numbers',
      render: section(NUMBERS),
    },
    {
      id: 'accounts',
      kind: 'other',
      label: 'The accounts, with what stands on them',
      alone: true,
      render: section(NUMBERS, { act: START }),
    },
    {
      id: 'accounts-two',
      kind: 'error',
      label: 'Two accounts fit: the owner has to choose',
      alone: true,
      render: section(NUMBERS_TWO, { act: LAST }),
    },
    {
      id: 'last',
      kind: 'other',
      label: 'The last filed return',
      alone: true,
      render: section(NUMBERS, { act: LAST }),
    },
    {
      id: 'check',
      kind: 'other',
      label: 'All that changes, before the yes',
      alone: true,
      render: section(NUMBERS, { act: CHECK }),
    },
    {
      id: 'check-more',
      kind: 'other',
      label: 'With bills whose VAT couldn’t be deducted',
      alone: true,
      render: section(NUMBERS, { act: CHECK, preview: NUMBERS_PREVIEW_MORE }),
    },
    {
      id: 'check-early',
      kind: 'other',
      label: 'VAT in the books before the first return',
      alone: true,
      render: section(NUMBERS, {
        act: [
          ...LAST,
          '[data-test=vat-numbers-last-none]',
          ['[data-test=vat-numbers-period]', '2026-07'],
          NEXT,
        ],
        preview: NUMBERS_PREVIEW_EARLY,
      }),
    },
    {
      id: 'given',
      kind: 'other',
      label: 'Given on this page: they can be taken back',
      render: section(NUMBERS_GIVEN),
    },
    {
      id: 'take-back',
      kind: 'other',
      label: 'Taking them back',
      alone: true,
      render: section(NUMBERS_GIVEN, {
        act: ['[data-test=vat-numbers-take-back]'],
      }),
    },
    {
      id: 'both',
      kind: 'other',
      label: 'One account with the VAT of both sides',
      render: section(NUMBERS_BOTH),
    },
    {
      id: 'no-method',
      kind: 'other',
      label: 'The VAT method isn’t saved',
      render: section(NUMBERS_NO_METHOD),
    },
    {
      id: 'not-owner',
      kind: 'disabled',
      label: 'Another person: only the owner can',
      render: section(NUMBERS, { owner: false }),
    },
    {
      id: 'refused',
      kind: 'error',
      label: 'Refused: the books changed meanwhile',
      alone: true,
      render: section(NUMBERS, {
        act: [...CHECK, '[data-test=vat-numbers-save]'],
        save: refused(409, 'CONFLICT', 'Changed.', { reason: 'STATE_CHANGED' }),
      }),
    },
    {
      id: 'saving',
      kind: 'loading',
      label: 'Saving',
      alone: true,
      render: section(NUMBERS, {
        act: [...CHECK, '[data-test=vat-numbers-save]'],
        save: WAITING,
      }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the button',
      focus: '[data-test=vat-numbers-start]',
      render: section(NUMBERS),
    },
    {
      id: 'vi',
      kind: 'long',
      label: 'In Vietnamese, with nearly all that can be said',
      alone: true,
      render: section(NUMBERS, {
        act: CHECK,
        lang: 'vi',
        preview: NUMBERS_PREVIEW_MORE,
      }),
    },
  ],
});
